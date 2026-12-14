using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using StockApi.Data;
using StockApi.Models;
using StockApi.Services;

namespace StockApi.Controllers
{
    /// <summary>
    /// Devoluciones y cambios de productos, y vales a favor.
    /// Cualquier usuario puede registrarlas (atienden al cliente); queda registrado quién y por qué.
    /// </summary>
    [Authorize]
    [ApiController]
    public class DevolucionesController : ControllerBase
    {
        private readonly AppDbContext _context;
        private readonly FacturacionService _facturacion;

        public DevolucionesController(AppDbContext context, FacturacionService facturacion)
        {
            _context = context;
            _facturacion = facturacion;
        }

        // GET api/ventas/5/devoluciones
        [HttpGet("api/ventas/{ventaId}/devoluciones")]
        public async Task<ActionResult<object>> GetDeVenta(int ventaId)
        {
            var lista = await _context.Devoluciones.Include(d => d.Items).Include(d => d.Vale)
                .Where(d => d.VentaId == ventaId).OrderBy(d => d.Fecha).ToListAsync();
            var notas = lista.Where(d => d.NotaCreditoId != null).Select(d => d.NotaCreditoId!.Value).ToList();
            var nc = await _context.Facturas.Where(f => notas.Contains(f.Id))
                .ToDictionaryAsync(f => f.Id, f => FacturacionService.NumeroFormateado(f.PuntoVenta, f.Numero));
            return Ok(lista.Select(d => new
            {
                d.Id, d.Fecha, d.Usuario, d.Motivo, d.Moneda, d.Total, d.Destino, d.MedioReintegro,
                vale = d.Vale == null ? null : new { d.Vale.Codigo, d.Vale.Saldo },
                notaCreditoId = d.NotaCreditoId,
                notaCredito = d.NotaCreditoId != null && nc.TryGetValue(d.NotaCreditoId.Value, out var n) ? n : null,
                items = d.Items.Select(i => new { i.Descripcion, i.Cantidad, i.Importe }),
            }));
        }

        // POST api/ventas/5/devoluciones
        [HttpPost("api/ventas/{ventaId}/devoluciones")]
        public async Task<ActionResult<object>> Registrar(int ventaId, [FromBody] DevolucionRequest req, CancellationToken ct)
        {
            var venta = await _context.Ventas.Include(v => v.Items).FirstOrDefaultAsync(v => v.Id == ventaId, ct);
            if (venta == null) return NotFound();
            if (venta.Anulada) return Error("La venta está anulada.");
            if (venta.Estado != EstadosVenta.Pagada || !venta.StockDescontado)
                return Error("La venta es una seña con saldo pendiente: si el cliente se arrepiente, anúlela.");
            if (string.IsNullOrWhiteSpace(req.Motivo)) return Error("Indique el motivo de la devolución.");
            if (req.Destino != DestinosDevolucion.Reintegro && req.Destino != DestinosDevolucion.Vale)
                return Error("Destino inválido.");
            if (req.Destino == DestinosDevolucion.Reintegro
                && req.MedioReintegro != MediosMovimiento.Efectivo && req.MedioReintegro != MediosMovimiento.Transferencia)
                return Error("Indique cómo se devuelve el dinero: efectivo o transferencia.");

            var pedidos = (req.Items ?? new()).Where(i => i.Cantidad > 0).ToList();
            if (pedidos.Count == 0) return Error("Indique qué productos se devuelven.");

            // Valor de cada unidad = lo que se pagó por ella: subtotal de la línea con su descuento,
            // repartiendo proporcionalmente el descuento general. No incluye el recargo de tarjeta.
            var sumaLineas = venta.Items.Sum(i => i.Subtotal);
            var factor = sumaLineas > 0 ? VentaPagosService.Neto(venta) / sumaLineas : 0;

            var devolucion = new Devolucion
            {
                VentaId = venta.Id,
                Fecha = Hora.Ahora(),
                Usuario = User.Email(),
                Motivo = req.Motivo.Trim(),
                Moneda = venta.Moneda,
                Destino = req.Destino,
                MedioReintegro = req.Destino == DestinosDevolucion.Reintegro ? req.MedioReintegro : null,
            };

            foreach (var p in pedidos.GroupBy(p => p.VentaItemId))
            {
                var linea = venta.Items.FirstOrDefault(i => i.Id == p.Key);
                if (linea == null) return Error("Uno de los productos no pertenece a la venta.");
                var cantidad = p.Sum(x => x.Cantidad);
                var disponible = linea.Cantidad - linea.CantidadDevuelta;
                if (cantidad > disponible)
                    return Error($"De \"{linea.Descripcion}\" se pueden devolver hasta {disponible} unidad(es).");

                // Si se devuelve lo último de la línea, se usa el resto exacto para no dejar centavos
                var valorLinea = Math.Round(linea.Subtotal * factor, 2);
                var yaDevuelto = Math.Round(valorLinea * linea.CantidadDevuelta / linea.Cantidad, 2);
                var importe = cantidad == disponible
                    ? valorLinea - yaDevuelto
                    : Math.Round(valorLinea * cantidad / linea.Cantidad, 2);

                devolucion.Items.Add(new DevolucionItem
                {
                    VentaItemId = linea.Id,
                    ItemId = linea.ItemId,
                    Descripcion = linea.Descripcion,
                    Cantidad = cantidad,
                    Importe = importe,
                });
                linea.CantidadDevuelta += cantidad;
            }
            devolucion.Total = devolucion.Items.Sum(i => i.Importe);

            // El stock vuelve al inventario
            var ids = devolucion.Items.Select(i => i.ItemId).Distinct().ToList();
            var productos = await _context.Items.Where(i => ids.Contains(i.Id)).ToDictionaryAsync(i => i.Id, ct);
            foreach (var it in devolucion.Items)
                if (productos.TryGetValue(it.ItemId, out var prod))
                    prod.Stock = (prod.Stock ?? 0) + it.Cantidad;

            // ¿Qué recibe el cliente?
            if (devolucion.Destino == DestinosDevolucion.Vale)
            {
                devolucion.Vale = new Vale
                {
                    Codigo = await NuevoCodigoValeAsync(),
                    ClienteNombre = string.IsNullOrWhiteSpace(req.ClienteNombre) ? venta.ClienteNombre : req.ClienteNombre.Trim(),
                    Moneda = venta.Moneda,
                    Monto = devolucion.Total,
                    Saldo = devolucion.Total,
                    Fecha = devolucion.Fecha,
                    Usuario = devolucion.Usuario,
                    Observaciones = $"Devolución de la venta #{venta.Id}",
                };
            }
            else
            {
                var (caja, errorCaja) = await SalidaDeCajaAsync(devolucion.MedioReintegro!, venta.Moneda, devolucion.Total,
                    $"Devolución venta #{venta.Id}: {devolucion.Motivo}");
                if (errorCaja != null) return Error(errorCaja);
                devolucion.CajaSesionId = caja;
            }
            _context.Devoluciones.Add(devolucion);

            // Venta facturada: Nota de crédito C por lo devuelto (guarda todo junto con la NC)
            var factura = await _context.Facturas.FirstOrDefaultAsync(f => f.VentaId == venta.Id
                && f.Tipo == TiposComprobante.FacturaC && f.Estado == EstadosComprobante.Emitida
                && f.Entorno == _facturacion.Entorno, ct);
            if (factura != null)
            {
                var importeArs = CotizacionService.Convertir(devolucion.Total, venta.Moneda, Monedas.ARS, venta.Cotizacion);
                try { await _facturacion.NotaCreditoDevolucionAsync(factura, importeArs, devolucion, User.Email(), ct); }
                catch (ArcaException ex) { return Error($"No se registró la devolución: ARCA no autorizó la nota de crédito. {ex.Message}"); }
            }
            else
            {
                await _context.SaveChangesAsync(ct);
            }

            return Ok(new
            {
                devolucion.Id,
                devolucion.Total,
                devolucion.Moneda,
                devolucion.Destino,
                devolucion.MedioReintegro,
                vale = devolucion.Vale == null ? null : new { devolucion.Vale.Codigo, devolucion.Vale.Saldo, devolucion.Vale.Moneda, devolucion.Vale.ClienteNombre },
                notaCreditoId = devolucion.NotaCreditoId,
            });
        }

        // GET api/vales?conSaldo=true
        [HttpGet("api/vales")]
        public async Task<ActionResult<IEnumerable<Vale>>> GetVales([FromQuery] bool conSaldo = true) =>
            await _context.Vales.Where(v => !conSaldo || v.Saldo > 0).OrderByDescending(v => v.Fecha).Take(200).ToListAsync();

        // GET api/vales/V123456
        [HttpGet("api/vales/{codigo}")]
        public async Task<ActionResult<Vale>> GetVale(string codigo)
        {
            var vale = await _context.Vales.FirstOrDefaultAsync(v => v.Codigo == codigo.Trim().ToUpper());
            return vale == null ? NotFound(new { message = $"No existe el vale {codigo}." }) : vale;
        }

        // POST api/vales/V123456/reintegrar  -> devuelve en dinero el saldo (o parte) de un vale
        [HttpPost("api/vales/{codigo}/reintegrar")]
        public async Task<ActionResult<Vale>> Reintegrar(string codigo, [FromBody] ReintegroValeRequest req)
        {
            var vale = await _context.Vales.FirstOrDefaultAsync(v => v.Codigo == codigo.Trim().ToUpper());
            if (vale == null) return NotFound(new { message = $"No existe el vale {codigo}." });
            if (req.Medio != MediosMovimiento.Efectivo && req.Medio != MediosMovimiento.Transferencia)
                return Error("Indique cómo se devuelve el dinero: efectivo o transferencia.");
            var monto = Math.Round(req.Monto ?? vale.Saldo, 2);
            if (monto <= 0 || monto > vale.Saldo) return Error($"El vale tiene un saldo de {vale.Moneda} {vale.Saldo:N2}.");

            var (_, errorCaja) = await SalidaDeCajaAsync(req.Medio, vale.Moneda, monto, $"Reintegro del vale {vale.Codigo}");
            if (errorCaja != null) return Error(errorCaja);
            vale.Saldo -= monto;
            await _context.SaveChangesAsync();
            return vale;
        }

        /// <summary>Registra en la caja abierta la salida del dinero devuelto al cliente.</summary>
        private async Task<(int? cajaId, string? error)> SalidaDeCajaAsync(string medio, string moneda, decimal monto, string concepto)
        {
            var caja = await CajaService.ObtenerAbiertaAsync(_context);
            if (caja == null) return (null, "No hay una caja abierta para devolver el dinero.");

            if (medio == MediosMovimiento.Efectivo)
            {
                var resumen = await CajaService.CalcularAsync(_context, caja);
                var disponible = moneda == Monedas.ARS ? resumen.EsperadoArs : resumen.EsperadoUsd;
                if (monto > disponible)
                    return (null, $"No hay suficiente efectivo en caja ({moneda} {disponible:N2}). Devuelva por transferencia o con un vale.");
            }

            _context.MovimientosCaja.Add(new MovimientoCaja
            {
                CajaSesionId = caja.Id,
                Fecha = Hora.Ahora(),
                Tipo = TiposMovimiento.Devolucion,
                Moneda = moneda,
                Monto = monto,
                MedioPago = medio,
                MontoEfectivo = medio == MediosMovimiento.Efectivo ? monto : 0,
                MontoTransferencia = medio == MediosMovimiento.Transferencia ? monto : 0,
                Concepto = concepto.Length > 250 ? concepto[..250] : concepto,
                Usuario = User.Email(),
            });
            return (caja.Id, null);
        }

        private async Task<string> NuevoCodigoValeAsync()
        {
            while (true)
            {
                var codigo = "V" + Random.Shared.Next(100000, 999999);
                if (!await _context.Vales.AnyAsync(v => v.Codigo == codigo)) return codigo;
            }
        }

        private BadRequestObjectResult Error(string mensaje) => BadRequest(new { message = mensaje });
    }
}

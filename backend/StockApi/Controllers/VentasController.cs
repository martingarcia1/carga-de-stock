using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using StockApi.Data;
using StockApi.Models;
using StockApi.Services;

namespace StockApi.Controllers
{
    [Authorize]
    [Route("api/[controller]")]
    [ApiController]
    public class VentasController : ControllerBase
    {
        private readonly AppDbContext _context;
        private readonly CotizacionService _cotizacion;

        public VentasController(AppDbContext context, CotizacionService cotizacion)
        {
            _context = context;
            _cotizacion = cotizacion;
        }

        // GET: api/Ventas?desde=2026-11-01&hasta=2026-11-04&page=1&pageSize=20&usuario=&facturaEstado=
        [HttpGet]
        public async Task<ActionResult<PaginatedResponse<Venta>>> GetVentas(
            [FromQuery] DateTime? desde,
            [FromQuery] DateTime? hasta,
            [FromQuery] string? facturaEstado,
            [FromQuery] bool soloConDescuento = false,
            [FromQuery] string? estado = null,
            [FromQuery] int page = 1,
            [FromQuery] int pageSize = 20)
        {
            var query = _context.Ventas.Include(v => v.Items).Include(v => v.Pagos).AsQueryable();

            // Un vendedor sólo ve sus propias ventas (salvo las señas pendientes: cualquiera puede cobrar el saldo)
            if (!Roles.EsGestion(User.Rol()) && estado != EstadosVenta.Reservada)
            {
                var email = User.Email();
                query = query.Where(v => v.Usuario == email);
            }

            // Las señas pendientes se listan sin importar la fecha (se buscan para cobrar el saldo)
            if (estado == EstadosVenta.Reservada)
                query = query.Where(v => v.Estado == EstadosVenta.Reservada && !v.Anulada);
            else
            {
                if (desde.HasValue) query = query.Where(v => v.Fecha >= desde.Value.Date);
                if (hasta.HasValue) query = query.Where(v => v.Fecha < hasta.Value.Date.AddDays(1));
            }
            if (!string.IsNullOrEmpty(facturaEstado)) query = query.Where(v => v.FacturaEstado == facturaEstado);
            if (soloConDescuento) query = query.Where(v => v.Descuento > 0);

            pageSize = Math.Clamp(pageSize, 1, 200);
            page = Math.Max(1, page);

            var total = await query.CountAsync();
            var data = await query
                .OrderByDescending(v => v.Fecha)
                .Skip((page - 1) * pageSize)
                .Take(pageSize)
                .AsSplitQuery()
                .ToListAsync();

            return Ok(new PaginatedResponse<Venta>(data, total, page, pageSize));
        }

        // GET: api/Ventas/5
        [HttpGet("{id}")]
        public async Task<ActionResult<Venta>> GetVenta(int id)
        {
            var venta = await _context.Ventas.Include(v => v.Items).Include(v => v.Pagos).FirstOrDefaultAsync(v => v.Id == id);
            if (venta == null) return NotFound();
            if (!Roles.EsGestion(User.Rol()) && venta.Usuario != User.Email() && venta.Estado != EstadosVenta.Reservada) return Forbid();
            return venta;
        }

        // GET: api/Ventas/reservas -> unidades reservadas por señas pendientes { itemId: cantidad }
        [HttpGet("reservas")]
        public async Task<ActionResult<Dictionary<int, int>>> GetReservas() =>
            await VentaPagosService.ReservadoPorProductoAsync(_context);

        // POST: api/Ventas/5/pagos -> cobra parte o todo el saldo de una seña.
        // Cualquier usuario puede cobrar (como al vender); el dinero entra a la caja abierta.
        [HttpPost("{id}/pagos")]
        public async Task<ActionResult<Venta>> RegistrarPagos(int id, [FromBody] RegistrarPagosRequest req)
        {
            var venta = await _context.Ventas.Include(v => v.Items).Include(v => v.Pagos).FirstOrDefaultAsync(v => v.Id == id);
            if (venta == null) return NotFound();
            if (venta.Anulada) return BadRequest(new { message = "La venta está anulada." });
            if (venta.Estado != EstadosVenta.Reservada || venta.Saldo <= 0)
                return BadRequest(new { message = "La venta no tiene saldo pendiente." });
            if (req.Pagos == null || req.Pagos.Count == 0)
                return BadRequest(new { message = "Indique al menos un pago." });

            var caja = await CajaService.ObtenerAbiertaAsync(_context);
            if (caja == null)
                return BadRequest(new { message = "No hay una caja abierta. Abra la caja antes de cobrar." });

            var config = await ConfiguracionService.ObtenerAsync(_context);
            var (pagos, error) = VentaPagosService.Armar(req.Pagos, venta.Saldo, config, caja.Id, User.Email());
            if (error != null) return BadRequest(new { message = error });

            using var tx = await _context.Database.BeginTransactionAsync();
            var errorVale = await VentaPagosService.AplicarValesAsync(_context, req.Pagos, pagos, venta.Moneda, venta.Cotizacion);
            if (errorVale != null) return BadRequest(new { message = errorVale });
            venta.Pagos.AddRange(pagos);
            VentaPagosService.Recalcular(venta);

            // Saldo cancelado: recién ahora se descuenta el stock reservado
            if (venta.Estado == EstadosVenta.Pagada)
            {
                var errorStock = await VentaPagosService.DescontarStockAsync(_context, venta);
                if (errorStock != null) return BadRequest(new { message = errorStock });
            }

            await _context.SaveChangesAsync();
            await tx.CommitAsync();
            return venta;
        }

        // POST: api/Ventas
        [HttpPost]
        public async Task<ActionResult<Venta>> PostVenta([FromBody] VentaRequest req)
        {
            // ---------- Validaciones ----------
            if (req.Items == null || req.Items.Count == 0)
                return BadRequest(new { message = "La venta debe tener al menos un producto." });
            if (!Monedas.EsValida(req.Moneda))
                return BadRequest(new { message = "Moneda inválida. Use ARS o USD." });
            if (req.Items.Any(i => i.Cantidad <= 0))
                return BadRequest(new { message = "Las cantidades deben ser mayores a cero." });
            if (req.Items.Any(i => i.Descuento < 0) || req.DescuentoGeneral < 0)
                return BadRequest(new { message = "Los descuentos no pueden ser negativos." });

            var caja = await CajaService.ObtenerAbiertaAsync(_context);
            if (caja == null)
                return BadRequest(new { message = "No hay una caja abierta. Abra la caja antes de registrar ventas." });

            CotizacionInfo cotizacion;
            try { cotizacion = await _cotizacion.ObtenerAsync(); }
            catch (InvalidOperationException ex) { return BadRequest(new { message = ex.Message }); }

            var ids = req.Items.Select(i => i.ItemId).Distinct().ToList();
            var productos = await _context.Items.Where(i => ids.Contains(i.Id)).ToDictionaryAsync(i => i.Id);

            var venta = new Venta
            {
                Fecha = Hora.Ahora(),
                Usuario = User.Email(),
                CajaSesionId = caja.Id,
                Moneda = req.Moneda,
                Cotizacion = cotizacion.Valor,
                ClienteNombre = req.ClienteNombre?.Trim(),
                ClienteDocTipo = string.IsNullOrWhiteSpace(req.ClienteDocNro) ? null : req.ClienteDocTipo,
                ClienteDocNro = req.ClienteDocNro?.Trim(),
                ClienteCondicionIva = req.ClienteCondicionIva,
                Observaciones = req.Observaciones,
                DescuentoGeneral = Math.Round(req.DescuentoGeneral, 2),
                DescuentoMotivo = req.DescuentoMotivo?.Trim(),
            };

            foreach (var id in ids)
                if (!productos.ContainsKey(id))
                    return BadRequest(new { message = $"No existe el producto con ID {id}." });

            foreach (var linea in req.Items)
            {
                var prod = productos[linea.ItemId];
                var monedaProd = Monedas.EsValida(prod.Moneda) ? prod.Moneda : Monedas.ARS;
                var unitario = CotizacionService.Convertir(prod.Precio, monedaProd, req.Moneda, cotizacion.Valor);
                var bruto = unitario * linea.Cantidad;
                var desc = Math.Round(linea.Descuento, 2);

                if (desc > bruto)
                    return BadRequest(new { message = $"El descuento de \"{prod.Nombre}\" supera su precio." });

                venta.Items.Add(new VentaItem
                {
                    ItemId = prod.Id,
                    Descripcion = prod.Nombre,
                    Sku = prod.Sku,
                    Cantidad = linea.Cantidad,
                    PrecioLista = prod.Precio,
                    MonedaLista = monedaProd,
                    PrecioUnitario = unitario,
                    Descuento = desc,
                    DescuentoMotivo = desc > 0 ? linea.DescuentoMotivo?.Trim() : null,
                    Subtotal = bruto - desc,
                });
            }

            venta.Subtotal = venta.Items.Sum(i => i.PrecioUnitario * i.Cantidad);
            var subtotalConDescLineas = venta.Items.Sum(i => i.Subtotal);
            if (venta.DescuentoGeneral > subtotalConDescLineas)
                return BadRequest(new { message = "El descuento general supera el total de la venta." });

            venta.Descuento = venta.Items.Sum(i => i.Descuento) + venta.DescuentoGeneral;
            var neto = VentaPagosService.Neto(venta);

            // Todo descuento debe quedar justificado (se registra quién y por qué)
            var sinMotivo = venta.Items.Any(i => i.Descuento > 0 && string.IsNullOrWhiteSpace(i.DescuentoMotivo))
                            && string.IsNullOrWhiteSpace(venta.DescuentoMotivo);
            if ((venta.DescuentoGeneral > 0 && string.IsNullOrWhiteSpace(venta.DescuentoMotivo)) || sinMotivo)
                return BadRequest(new { message = "Indique el motivo del descuento (ej. \"Pago contado efectivo\")." });

            // ---------- Pagos (combinados, con recargo de tarjeta, o seña) ----------
            // Sin pagos explícitos (versión anterior de la app): se cobra todo con MedioPago
            var pedido = req.Pagos is { Count: > 0 }
                ? req.Pagos
                : new List<PagoRequest> { new() { Medio = req.MedioPago, Monto = neto } };

            var config = await ConfiguracionService.ObtenerAsync(_context);
            var (pagos, errorPagos) = VentaPagosService.Armar(pedido, neto, config, caja.Id, venta.Usuario);
            if (errorPagos != null) return BadRequest(new { message = errorPagos });
            var errorVale = await VentaPagosService.AplicarValesAsync(_context, pedido, pagos, venta.Moneda, venta.Cotizacion);
            if (errorVale != null) return BadRequest(new { message = errorVale });
            venta.Pagos.AddRange(pagos);
            VentaPagosService.Recalcular(venta);

            if (venta.Estado == EstadosVenta.Reservada)
            {
                if (!req.EsSena)
                    return BadRequest(new { message = $"Los pagos no cubren el total: faltan {venta.Saldo:N2}. Si es una seña, márquela como seña." });
                if (pagos.Count == 0)
                    return BadRequest(new { message = "La seña necesita al menos un pago." });
                if (string.IsNullOrWhiteSpace(venta.ClienteNombre))
                    return BadRequest(new { message = "Para una seña indique el nombre del cliente (para identificar la reserva)." });
            }

            // La factura (ARCA) se emite aparte, con "Facturar esta venta": api/facturacion/ventas/{id}/facturar

            // ---------- Persistencia (venta + stock en una transacción) ----------
            using var tx = await _context.Database.BeginTransactionAsync();
            if (venta.Estado == EstadosVenta.Pagada)
            {
                // Pagada en el momento: se descuenta el stock (respetando lo reservado por señas)
                var errorStock = await VentaPagosService.DescontarStockAsync(_context, venta);
                if (errorStock != null) return BadRequest(new { message = errorStock });
            }
            else
            {
                // Seña: no se descuenta, pero tiene que haber unidades libres para reservar
                var (_, errorStock) = await VentaPagosService.ValidarDisponibleAsync(_context, venta.Items, null);
                if (errorStock != null) return BadRequest(new { message = errorStock });
            }
            _context.Ventas.Add(venta);
            await _context.SaveChangesAsync();
            await tx.CommitAsync();

            return CreatedAtAction(nameof(GetVenta), new { id = venta.Id }, venta);
        }

        // POST: api/Ventas/5/anular
        [HttpPost("{id}/anular")]
        [Authorize(Roles = Roles.Gestion)]
        public async Task<ActionResult<Venta>> Anular(int id, [FromBody] AnularVentaRequest req)
        {
            var venta = await _context.Ventas.Include(v => v.Items).Include(v => v.Pagos)
                .FirstOrDefaultAsync(v => v.Id == id);
            if (venta == null) return NotFound();
            if (venta.Anulada) return BadRequest(new { message = "La venta ya está anulada." });
            if (venta.FacturaEstado == EstadosFactura.Emitida)
                return BadRequest(new { message = "La venta tiene factura emitida: primero anule la factura (Facturación > Anular), que emite la nota de crédito." });
            if (venta.Items.Any(i => i.CantidadDevuelta > 0))
                return BadRequest(new { message = "La venta tiene devoluciones registradas: use Devolución para el resto de los productos." });

            // Al anular, los pagos dejan de contar en su caja (= se devuelve el dinero).
            // Si alguno entró en una caja ya cerrada, la devolución se registra como movimiento de caja.
            var cajasIds = venta.Pagos.Select(p => p.CajaSesionId).Append(venta.CajaSesionId)
                .Where(c => c != null).Distinct().ToList();
            if (await _context.CajaSesiones.AnyAsync(c => cajasIds.Contains(c.Id) && !c.Abierta))
                return BadRequest(new { message = "Hay pagos de esta venta en una caja ya cerrada. Registre la devolución como gasto en la caja." });

            using var tx = await _context.Database.BeginTransactionAsync();
            // El stock sólo vuelve si se había descontado (una seña lo tenía sólo reservado)
            if (venta.StockDescontado)
            {
                var ids = venta.Items.Select(i => i.ItemId).ToList();
                var productos = await _context.Items.Where(i => ids.Contains(i.Id)).ToDictionaryAsync(i => i.Id);
                foreach (var linea in venta.Items)
                {
                    if (productos.TryGetValue(linea.ItemId, out var prod))
                        prod.Stock = (prod.Stock ?? 0) + linea.Cantidad;
                }
                venta.StockDescontado = false;
            }

            // Lo pagado con vales vuelve a esos vales
            await VentaPagosService.RestituirValesAsync(_context, venta.Pagos);

            venta.Anulada = true;
            venta.FechaAnulacion = Hora.Ahora();
            venta.UsuarioAnulacion = User.Email();
            venta.MotivoAnulacion = req.Motivo;
            if (venta.FacturaEstado != EstadosFactura.NoSolicitada)
                venta.FacturaEstado = EstadosFactura.NoSolicitada;

            await _context.SaveChangesAsync();
            await tx.CommitAsync();
            return venta;
        }
    }
}

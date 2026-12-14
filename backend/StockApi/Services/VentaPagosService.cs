using Microsoft.EntityFrameworkCore;
using StockApi.Data;
using StockApi.Models;

namespace StockApi.Services
{
    /// <summary>
    /// Pagos de una venta: pagos combinados, recargo por tarjeta y señas (pagos parciales).
    ///   - Cada pago cancela una parte del precio (Monto). Las tarjetas suman un recargo encima.
    ///   - Crédito: el % lo carga el vendedor. Débito: el % de Configuración (RecargoDebito).
    ///   - Mientras haya saldo, la venta está Reservada y el stock no se descuenta (pero queda reservado).
    /// </summary>
    public static class VentaPagosService
    {
        public const decimal RecargoMaximo = 200m;

        /// <summary>Precio de la venta sin recargos (Subtotal - descuentos).</summary>
        public static decimal Neto(Venta v) => v.Subtotal - v.Descuento;

        /// <summary>
        /// Arma los pagos a partir del pedido y valida montos y recargos.
        /// <paramref name="saldo"/> es lo máximo que pueden cancelar entre todos.
        /// </summary>
        public static (List<VentaPago> pagos, string? error) Armar(
            IEnumerable<PagoRequest> pedido, decimal saldo, Configuracion config, int? cajaId, string usuario)
        {
            var pagos = new List<VentaPago>();
            var ahora = Hora.Ahora();

            foreach (var p in pedido)
            {
                if (!MediosPago.Todos.Contains(p.Medio))
                    return (pagos, $"Medio de pago inválido: {p.Medio}.");
                var monto = Math.Round(p.Monto, 2);
                if (monto <= 0)
                    return (pagos, "Cada pago debe tener un monto mayor a cero.");

                decimal porcentaje = p.Medio switch
                {
                    MediosPago.Credito => Math.Round(p.RecargoPorcentaje, 2),
                    MediosPago.Debito => config.RecargoDebito,
                    _ => 0m
                };
                if (porcentaje < 0 || porcentaje > RecargoMaximo)
                    return (pagos, $"El recargo debe estar entre 0% y {RecargoMaximo:0}%.");
                if (p.Cuotas is < 1 or > 60)
                    return (pagos, "Cantidad de cuotas inválida.");

                pagos.Add(new VentaPago
                {
                    Fecha = ahora,
                    Medio = p.Medio,
                    Monto = monto,
                    RecargoPorcentaje = porcentaje,
                    Recargo = Math.Round(monto * porcentaje / 100m, 2),
                    Cuotas = p.Medio == MediosPago.Credito ? p.Cuotas : null,
                    CajaSesionId = cajaId,
                    Usuario = usuario,
                });
            }

            if (pagos.Sum(p => p.Monto) > saldo)
                return (pagos, $"Los pagos superan lo que falta pagar ({saldo:N2}).");

            return (pagos, null);
        }

        /// <summary>
        /// Pagos con vale: valida el código y el saldo, y lo descuenta del vale.
        /// <paramref name="pedido"/> y <paramref name="pagos"/> van en el mismo orden (ver Armar).
        /// </summary>
        public static async Task<string?> AplicarValesAsync(AppDbContext db, IList<PagoRequest> pedido, IList<VentaPago> pagos,
            string monedaVenta, decimal cotizacion)
        {
            for (var i = 0; i < pagos.Count; i++)
            {
                if (pagos[i].Medio != MediosPago.Vale) continue;
                var codigo = (pedido[i].ValeCodigo ?? "").Trim().ToUpperInvariant();
                if (codigo.Length == 0) return "Indique el código del vale.";
                var vale = await db.Vales.FirstOrDefaultAsync(v => v.Codigo == codigo);
                if (vale == null) return $"No existe el vale {codigo}.";

                var descontar = CotizacionService.Convertir(pagos[i].Monto, monedaVenta, vale.Moneda, cotizacion);
                if (descontar > vale.Saldo + 0.005m)
                    return $"El vale {codigo} tiene un saldo de {vale.Moneda} {vale.Saldo:N2}.";

                vale.Saldo = Math.Max(0, vale.Saldo - descontar);
                pagos[i].ValeId = vale.Id;
                pagos[i].MontoVale = descontar;
            }
            return null;
        }

        /// <summary>Devuelve a sus vales lo que se había usado en estos pagos (al anular una venta).</summary>
        public static async Task RestituirValesAsync(AppDbContext db, IEnumerable<VentaPago> pagos)
        {
            foreach (var p in pagos.Where(p => p.ValeId != null && p.MontoVale > 0))
            {
                var vale = await db.Vales.FindAsync(p.ValeId);
                if (vale != null) vale.Saldo += p.MontoVale!.Value;
            }
        }

        /// <summary>Recalcula recargo, total, saldo, estado y medio de pago a partir de los pagos.</summary>
        public static void Recalcular(Venta v)
        {
            v.Recargo = v.Pagos.Sum(p => p.Recargo);
            v.Total = Neto(v) + v.Recargo;
            v.TotalArs = CotizacionService.Convertir(v.Total, v.Moneda, Monedas.ARS, v.Cotizacion);
            v.Saldo = Math.Max(0, Neto(v) - v.Pagos.Sum(p => p.Monto));
            v.Estado = v.Saldo > 0 ? EstadosVenta.Reservada : EstadosVenta.Pagada;

            var medios = v.Pagos.Select(p => p.Medio).Distinct().ToList();
            v.MedioPago = medios.Count switch
            {
                0 => v.MedioPago,
                1 => medios[0],
                _ => MediosPago.Combinado
            };
        }

        /// <summary>Unidades reservadas por señas pendientes, por producto (opcionalmente sin contar una venta).</summary>
        public static Task<Dictionary<int, int>> ReservadoPorProductoAsync(AppDbContext db, int? excluirVentaId = null) =>
            db.VentaItems
                .Where(i => i.Venta!.Estado == EstadosVenta.Reservada && !i.Venta.Anulada && !i.Venta.StockDescontado
                            && (excluirVentaId == null || i.VentaId != excluirVentaId))
                .GroupBy(i => i.ItemId)
                .Select(g => new { g.Key, Cantidad = g.Sum(i => i.Cantidad) })
                .ToDictionaryAsync(x => x.Key, x => x.Cantidad);

        /// <summary>
        /// Descuenta el stock de la venta (al confirmarla pagada o al completar la seña).
        /// Devuelve un error si algún producto ya no tiene stock suficiente.
        /// </summary>
        public static async Task<string?> DescontarStockAsync(AppDbContext db, Venta v)
        {
            if (v.StockDescontado) return null;

            var (productos, error) = await ValidarDisponibleAsync(db, v.Items, v.Id);
            if (error != null) return error;

            foreach (var linea in v.Items)
                if (productos.TryGetValue(linea.ItemId, out var prod))
                    prod.Stock = (prod.Stock ?? 0) - linea.Cantidad;

            v.StockDescontado = true;
            return null;
        }

        /// <summary>
        /// Controla que haya unidades disponibles (stock menos lo reservado por otras señas).
        /// Devuelve los productos cargados (con tracking) para poder descontarles el stock.
        /// </summary>
        public static async Task<(Dictionary<int, Item> productos, string? error)> ValidarDisponibleAsync(
            AppDbContext db, IEnumerable<VentaItem> items, int? excluirVentaId)
        {
            var lista = items.ToList();
            var ids = lista.Select(i => i.ItemId).Distinct().ToList();
            var productos = await db.Items.Where(i => ids.Contains(i.Id)).ToDictionaryAsync(i => i.Id);
            var reservado = await ReservadoPorProductoAsync(db, excluirVentaId);

            foreach (var g in lista.GroupBy(i => i.ItemId))
            {
                if (!productos.TryGetValue(g.Key, out var prod))
                    return (productos, $"No existe el producto con ID {g.Key}.");
                var reservadas = reservado.GetValueOrDefault(g.Key);
                var disponible = (prod.Stock ?? 0) - reservadas;
                var cantidad = g.Sum(i => i.Cantidad);
                if (disponible < cantidad)
                    return (productos, $"Stock insuficiente para \"{prod.Nombre}\". Disponible: {Math.Max(0, disponible)}"
                        + (reservadas > 0 ? $" ({reservadas} reservada/s por señas)" : "") + $", solicitado: {cantidad}.");
            }
            return (productos, null);
        }
    }
}

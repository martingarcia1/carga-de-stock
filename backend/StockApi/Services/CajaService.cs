using Microsoft.EntityFrameworkCore;
using StockApi.Data;
using StockApi.Models;

namespace StockApi.Services
{
    public record ResumenCaja(
        decimal FondoInicialArs,
        decimal FondoInicialUsd,
        decimal VentasEfectivoArs,
        decimal VentasEfectivoUsd,
        decimal IngresosArs,
        decimal IngresosUsd,
        decimal GastosArs,
        decimal GastosUsd,
        decimal RendicionesArs,
        decimal RendicionesUsd,
        decimal EsperadoArs,
        decimal EsperadoUsd,
        int CantidadVentas,
        Dictionary<string, decimal> VentasPorMedioArs,
        Dictionary<string, decimal> VentasPorMedioUsd,
        // Movimientos por transferencia: se informan, pero no cambian el efectivo esperado
        decimal TransferenciasIngresoArs,
        decimal TransferenciasIngresoUsd,
        decimal TransferenciasSalidaArs,
        decimal TransferenciasSalidaUsd,
        // Dinero en efectivo devuelto a clientes (devoluciones de productos y reintegros de vales)
        decimal DevolucionesArs,
        decimal DevolucionesUsd);

    public static class CajaService
    {
        public static Task<CajaSesion?> ObtenerAbiertaAsync(AppDbContext context) =>
            context.CajaSesiones.FirstOrDefaultAsync(c => c.Abierta);

        /// <summary>
        /// Calcula cuánto efectivo debería haber en la caja: fondo inicial + ventas en efectivo
        /// + ingresos - gastos - rendiciones. Las ventas anuladas no cuentan.
        /// </summary>
        public static async Task<ResumenCaja> CalcularAsync(AppDbContext context, CajaSesion sesion)
        {
            // Lo cobrado en esta caja: cada pago entra en la caja abierta al cobrarlo
            // (una seña puede cobrarse en varios días). Los pagos de ventas anuladas no cuentan.
            var ventas = await context.VentaPagos
                .Where(p => p.CajaSesionId == sesion.Id && !p.Venta!.Anulada)
                .Select(p => new { p.Venta!.Moneda, MedioPago = p.Medio, Total = p.Monto + p.Recargo })
                .ToListAsync();
            var cantidadVentas = await context.Ventas.CountAsync(v => v.CajaSesionId == sesion.Id && !v.Anulada);

            var movimientos = await context.MovimientosCaja
                .Where(m => m.CajaSesionId == sesion.Id)
                .ToListAsync();

            decimal SumVentas(string moneda) => ventas
                .Where(v => v.Moneda == moneda && v.MedioPago == MediosPago.Efectivo).Sum(v => v.Total);
            // Sólo la parte en efectivo de cada movimiento entra o sale del cajón
            decimal SumMov(string tipo, string moneda) => movimientos
                .Where(m => m.Tipo == tipo && m.Moneda == moneda).Sum(m => m.MontoEfectivo);
            decimal SumTransf(bool salida, string moneda) => movimientos
                .Where(m => TiposMovimiento.EsSalida(m.Tipo) == salida && m.Moneda == moneda).Sum(m => m.MontoTransferencia);

            var ventasArs = SumVentas(Monedas.ARS);
            var ventasUsd = SumVentas(Monedas.USD);
            var ingArs = SumMov(TiposMovimiento.Ingreso, Monedas.ARS);
            var ingUsd = SumMov(TiposMovimiento.Ingreso, Monedas.USD);
            var gasArs = SumMov(TiposMovimiento.Gasto, Monedas.ARS);
            var gasUsd = SumMov(TiposMovimiento.Gasto, Monedas.USD);
            var renArs = SumMov(TiposMovimiento.Rendicion, Monedas.ARS);
            var renUsd = SumMov(TiposMovimiento.Rendicion, Monedas.USD);
            var devArs = SumMov(TiposMovimiento.Devolucion, Monedas.ARS);
            var devUsd = SumMov(TiposMovimiento.Devolucion, Monedas.USD);

            Dictionary<string, decimal> PorMedio(string moneda) => ventas
                .Where(v => v.Moneda == moneda)
                .GroupBy(v => v.MedioPago)
                .ToDictionary(g => g.Key, g => g.Sum(v => v.Total));

            return new ResumenCaja(
                sesion.FondoInicialArs, sesion.FondoInicialUsd,
                ventasArs, ventasUsd,
                ingArs, ingUsd,
                gasArs, gasUsd,
                renArs, renUsd,
                sesion.FondoInicialArs + ventasArs + ingArs - gasArs - renArs - devArs,
                sesion.FondoInicialUsd + ventasUsd + ingUsd - gasUsd - renUsd - devUsd,
                cantidadVentas,
                PorMedio(Monedas.ARS),
                PorMedio(Monedas.USD),
                SumTransf(false, Monedas.ARS),
                SumTransf(false, Monedas.USD),
                SumTransf(true, Monedas.ARS),
                SumTransf(true, Monedas.USD),
                devArs,
                devUsd);
        }
    }
}

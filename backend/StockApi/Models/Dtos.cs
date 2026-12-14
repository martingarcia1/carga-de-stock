using System.ComponentModel.DataAnnotations;

namespace StockApi.Models
{
    // ---------- Ventas ----------
    public class VentaItemRequest
    {
        public int ItemId { get; set; }
        public int Cantidad { get; set; } = 1;
        /// <summary>Descuento total de la línea en la moneda de cobro.</summary>
        public decimal Descuento { get; set; }
        public string? DescuentoMotivo { get; set; }
    }

    public class VentaRequest
    {
        [Required]
        public List<VentaItemRequest> Items { get; set; } = new();

        public string Moneda { get; set; } = Monedas.ARS;

        /// <summary>Compatibilidad: si no vienen Pagos, se cobra todo con este medio.</summary>
        public string MedioPago { get; set; } = MediosPago.Efectivo;

        /// <summary>Pagos de la venta (uno o varios = pago combinado).</summary>
        public List<PagoRequest>? Pagos { get; set; }

        /// <summary>True si los pagos no cubren el total: queda como seña y el stock se reserva.</summary>
        public bool EsSena { get; set; }

        public decimal DescuentoGeneral { get; set; }
        public string? DescuentoMotivo { get; set; }

        public bool Facturar { get; set; } = true;

        public string? ClienteNombre { get; set; }
        public string? ClienteDocTipo { get; set; }
        public string? ClienteDocNro { get; set; }
        public string ClienteCondicionIva { get; set; } = CondicionesIva.ConsumidorFinal;

        public string? Observaciones { get; set; }
    }

    public class PagoRequest
    {
        /// <summary>Efectivo | Debito | Credito | Transferencia | MercadoPago</summary>
        public string Medio { get; set; } = MediosPago.Efectivo;
        /// <summary>Parte del precio que se cancela con este pago, SIN recargo.</summary>
        public decimal Monto { get; set; }
        /// <summary>Sólo crédito: % de recargo que carga el vendedor. (Débito usa el de Configuración.)</summary>
        public decimal RecargoPorcentaje { get; set; }
        public int? Cuotas { get; set; }
        /// <summary>Sólo para Medio = Vale: código del vale a favor que se usa.</summary>
        public string? ValeCodigo { get; set; }
    }

    // ---------- Devoluciones y vales ----------
    public class DevolucionItemRequest
    {
        public int VentaItemId { get; set; }
        public int Cantidad { get; set; }
    }

    public class DevolucionRequest
    {
        [Required]
        public List<DevolucionItemRequest> Items { get; set; } = new();
        [Required, MaxLength(250)]
        public string Motivo { get; set; } = string.Empty;
        /// <summary>Reintegro (dinero) | Vale (saldo a favor; también para un cambio)</summary>
        public string Destino { get; set; } = DestinosDevolucion.Vale;
        /// <summary>Si Destino = Reintegro: Efectivo | Transferencia</summary>
        public string? MedioReintegro { get; set; }
        /// <summary>Nombre del cliente para el vale (si la venta no lo tiene).</summary>
        public string? ClienteNombre { get; set; }
    }

    public class ReintegroValeRequest
    {
        /// <summary>Efectivo | Transferencia</summary>
        public string Medio { get; set; } = MediosMovimiento.Efectivo;
        /// <summary>Cuánto se devuelve; vacío = todo el saldo.</summary>
        public decimal? Monto { get; set; }
    }

    /// <summary>Pagos posteriores de una seña.</summary>
    public class RegistrarPagosRequest
    {
        [Required]
        public List<PagoRequest> Pagos { get; set; } = new();
    }

    public class AnularVentaRequest
    {
        [Required, MaxLength(250)]
        public string Motivo { get; set; } = string.Empty;
    }

    // ---------- Caja ----------
    public class AbrirCajaRequest
    {
        [Range(0, double.MaxValue)]
        public decimal FondoInicialArs { get; set; }
        [Range(0, double.MaxValue)]
        public decimal FondoInicialUsd { get; set; }
    }

    public class MovimientoRequest
    {
        [Required]
        public string Tipo { get; set; } = TiposMovimiento.Gasto;
        public string Moneda { get; set; } = Monedas.ARS;
        [Range(0.01, double.MaxValue, ErrorMessage = "El monto debe ser mayor a cero")]
        public decimal Monto { get; set; }
        [Required, MaxLength(250)]
        public string Concepto { get; set; } = string.Empty;
        public string? RecibidoPor { get; set; }
        /// <summary>Efectivo | Transferencia | Combinado</summary>
        public string MedioPago { get; set; } = MediosMovimiento.Efectivo;
        /// <summary>Sólo para Combinado: cuánto del Monto fue por transferencia (el resto es efectivo).</summary>
        public decimal MontoTransferencia { get; set; }
    }

    public class ArqueoRequest
    {
        [Range(0, double.MaxValue)]
        public decimal ContadoArs { get; set; }
        [Range(0, double.MaxValue)]
        public decimal ContadoUsd { get; set; }
        [MaxLength(500)]
        public string? Observaciones { get; set; }
    }

    // ---------- Usuarios ----------
    public class UsuarioRequest
    {
        [Required, EmailAddress, MaxLength(100)]
        public string Email { get; set; } = string.Empty;
        [MaxLength(100)]
        public string? Nombre { get; set; }
        [Required]
        public string Rol { get; set; } = Roles.Vendedor;
        /// <summary>Obligatoria al crear; opcional al editar (si viene, se cambia).</summary>
        public string? Password { get; set; }
        public bool Activo { get; set; } = true;
    }

    public class CambiarPasswordRequest
    {
        [Required]
        public string PasswordActual { get; set; } = string.Empty;
        [Required, MinLength(6)]
        public string PasswordNueva { get; set; } = string.Empty;
    }
}

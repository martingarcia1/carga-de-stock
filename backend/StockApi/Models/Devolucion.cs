using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace StockApi.Models
{
    /// <summary>
    /// Devolución (total o parcial) de productos de una venta pagada. El stock vuelve al inventario y el
    /// cliente recibe el valor de lo devuelto en dinero (sale de la caja) o en un vale a favor.
    /// Un "cambio" es una devolución con vale que se usa enseguida en una venta nueva.
    /// Si la venta estaba facturada, se emite una Nota de Crédito C por el importe devuelto.
    /// </summary>
    [Table("Devoluciones")]
    public class Devolucion
    {
        [Key]
        public int Id { get; set; }

        public int VentaId { get; set; }

        [System.Text.Json.Serialization.JsonIgnore]
        [ForeignKey(nameof(VentaId))]
        public Venta? Venta { get; set; }

        public DateTime Fecha { get; set; }

        [MaxLength(100)]
        public string Usuario { get; set; } = string.Empty;

        [MaxLength(250)]
        public string Motivo { get; set; } = string.Empty;

        /// <summary>Moneda de la venta original (y del reintegro / vale).</summary>
        [MaxLength(3)]
        public string Moneda { get; set; } = Monedas.ARS;

        /// <summary>Valor de lo devuelto: lo que el cliente pagó por esas unidades (con descuentos, sin recargo de tarjeta).</summary>
        [Column(TypeName = "decimal(18,2)")]
        public decimal Total { get; set; }

        /// <summary>Reintegro (dinero) | Vale (saldo a favor)</summary>
        [MaxLength(20)]
        public string Destino { get; set; } = DestinosDevolucion.Vale;

        /// <summary>Si es Reintegro: Efectivo | Transferencia.</summary>
        [MaxLength(20)]
        public string? MedioReintegro { get; set; }

        public int? CajaSesionId { get; set; }

        public int? ValeId { get; set; }

        [ForeignKey(nameof(ValeId))]
        public Vale? Vale { get; set; }

        /// <summary>Nota de crédito C emitida por esta devolución (si la venta estaba facturada).</summary>
        public int? NotaCreditoId { get; set; }

        [System.Text.Json.Serialization.JsonIgnore]
        [ForeignKey(nameof(NotaCreditoId))]
        public Factura? NotaCredito { get; set; }

        public List<DevolucionItem> Items { get; set; } = new();
    }

    [Table("DevolucionItems")]
    public class DevolucionItem
    {
        [Key]
        public int Id { get; set; }

        public int DevolucionId { get; set; }

        [System.Text.Json.Serialization.JsonIgnore]
        [ForeignKey(nameof(DevolucionId))]
        public Devolucion? Devolucion { get; set; }

        public int VentaItemId { get; set; }
        public int ItemId { get; set; }

        [MaxLength(300)]
        public string? Descripcion { get; set; }

        public int Cantidad { get; set; }

        [Column(TypeName = "decimal(18,2)")]
        public decimal Importe { get; set; }
    }

    /// <summary>Saldo a favor de un cliente. Se usa como medio de pago ("Vale") o se reintegra en dinero.</summary>
    [Table("Vales")]
    public class Vale
    {
        [Key]
        public int Id { get; set; }

        /// <summary>Código que se le da al cliente (ej. V482913).</summary>
        [Required, MaxLength(12)]
        public string Codigo { get; set; } = string.Empty;

        [MaxLength(150)]
        public string? ClienteNombre { get; set; }

        [MaxLength(3)]
        public string Moneda { get; set; } = Monedas.ARS;

        [Column(TypeName = "decimal(18,2)")]
        public decimal Monto { get; set; }

        [Column(TypeName = "decimal(18,2)")]
        public decimal Saldo { get; set; }

        public DateTime Fecha { get; set; }

        [MaxLength(100)]
        public string Usuario { get; set; } = string.Empty;

        [MaxLength(250)]
        public string? Observaciones { get; set; }
    }

    public static class DestinosDevolucion
    {
        public const string Reintegro = "Reintegro";
        public const string Vale = "Vale";
    }
}

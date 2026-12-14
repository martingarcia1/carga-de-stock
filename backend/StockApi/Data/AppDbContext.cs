using Microsoft.EntityFrameworkCore;
using StockApi.Models;

namespace StockApi.Data
{
    public class AppDbContext : DbContext
    {
        public AppDbContext(DbContextOptions<AppDbContext> options) : base(options)
        {
        }

        public DbSet<Item> Items { get; set; }
        public DbSet<Egreso> Egresos { get; set; }
        public DbSet<Usuario> Usuarios { get; set; }
        public DbSet<Configuracion> Configuraciones { get; set; }
        public DbSet<Venta> Ventas { get; set; }
        public DbSet<VentaItem> VentaItems { get; set; }
        public DbSet<VentaPago> VentaPagos { get; set; }
        public DbSet<Devolucion> Devoluciones { get; set; }
        public DbSet<DevolucionItem> DevolucionItems { get; set; }
        public DbSet<Vale> Vales { get; set; }
        public DbSet<CajaSesion> CajaSesiones { get; set; }
        public DbSet<MovimientoCaja> MovimientosCaja { get; set; }
        public DbSet<Arqueo> Arqueos { get; set; }
        public DbSet<Cliente> Clientes { get; set; }
        public DbSet<Factura> Facturas { get; set; }
        public DbSet<ArcaTicket> ArcaTickets { get; set; }

        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            base.OnModelCreating(modelBuilder);

            // Aseguramos el mapeo de la entidad Item a la tabla Producto
            modelBuilder.Entity<Item>().ToTable("Producto");
            modelBuilder.Entity<Item>().Property(i => i.Moneda).HasDefaultValue(Monedas.ARS);

            modelBuilder.Entity<Usuario>().HasIndex(u => u.Email).IsUnique();
            modelBuilder.Entity<Usuario>().Property(u => u.Activo).HasDefaultValue(true);

            modelBuilder.Entity<Venta>().HasIndex(v => v.Fecha);
            modelBuilder.Entity<Venta>()
                .HasMany(v => v.Items)
                .WithOne(i => i.Venta)
                .HasForeignKey(i => i.VentaId)
                .OnDelete(DeleteBehavior.Cascade);

            modelBuilder.Entity<Venta>()
                .HasMany(v => v.Pagos)
                .WithOne(p => p.Venta)
                .HasForeignKey(p => p.VentaId)
                .OnDelete(DeleteBehavior.Cascade);
            modelBuilder.Entity<Devolucion>()
                .HasMany(d => d.Items)
                .WithOne(i => i.Devolucion)
                .HasForeignKey(i => i.DevolucionId)
                .OnDelete(DeleteBehavior.Cascade);
            modelBuilder.Entity<Devolucion>()
                .HasOne(d => d.Venta).WithMany().HasForeignKey(d => d.VentaId).OnDelete(DeleteBehavior.Restrict);
            modelBuilder.Entity<Devolucion>()
                .HasOne(d => d.NotaCredito).WithMany().HasForeignKey(d => d.NotaCreditoId).OnDelete(DeleteBehavior.Restrict);
            modelBuilder.Entity<Devolucion>().HasIndex(d => d.Fecha);
            modelBuilder.Entity<Vale>().HasIndex(v => v.Codigo).IsUnique();
            modelBuilder.Entity<VentaItem>().Property(i => i.CantidadDevuelta).HasDefaultValue(0);

            modelBuilder.Entity<VentaPago>().HasIndex(p => p.CajaSesionId);
            modelBuilder.Entity<VentaPago>().HasIndex(p => p.Fecha);
            modelBuilder.Entity<Venta>().HasIndex(v => v.Estado);
            modelBuilder.Entity<Venta>().Property(v => v.Estado).HasDefaultValue(EstadosVenta.Pagada);

            // No borrar productos que ya tienen ventas registradas
            modelBuilder.Entity<VentaItem>()
                .HasOne(i => i.Item)
                .WithMany()
                .HasForeignKey(i => i.ItemId)
                .OnDelete(DeleteBehavior.Restrict);

            modelBuilder.Entity<Venta>()
                .HasOne(v => v.CajaSesion)
                .WithMany()
                .HasForeignKey(v => v.CajaSesionId)
                .OnDelete(DeleteBehavior.Restrict);

            modelBuilder.Entity<CajaSesion>().HasIndex(c => c.Abierta);

            // ---------- Facturación ARCA ----------
            modelBuilder.Entity<Cliente>().HasIndex(c => new { c.DocTipo, c.DocNro }).IsUnique();

            // El número es único por entorno + tipo + punto de venta (pruebas y producción no se mezclan)
            modelBuilder.Entity<Factura>()
                .HasIndex(f => new { f.Entorno, f.Tipo, f.PuntoVenta, f.Numero }).IsUnique();
            modelBuilder.Entity<Factura>().HasIndex(f => f.Fecha);
            modelBuilder.Entity<Factura>().HasIndex(f => f.VentaId);
            modelBuilder.Entity<Factura>()
                .HasOne(f => f.Venta)
                .WithMany()
                .HasForeignKey(f => f.VentaId)
                .OnDelete(DeleteBehavior.Restrict);
        }
    }
}

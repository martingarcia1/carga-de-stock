using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using StockApi.Data;
using StockApi.Models;
using StockApi.Services;

namespace StockApi.Controllers
{
    [Authorize]
    [Route("api/[controller]")]
    [ApiController]
    public class ConfiguracionController : ControllerBase
    {
        private readonly AppDbContext _context;
        private readonly CotizacionService _cotizacion;

        public ConfiguracionController(AppDbContext context, CotizacionService cotizacion)
        {
            _context = context;
            _cotizacion = cotizacion;
        }

        // GET: api/Configuracion/cotizacion  -> disponible para todos (se muestra en el encabezado y en ventas)
        [HttpGet("cotizacion")]
        public async Task<ActionResult<CotizacionInfo>> GetCotizacion()
        {
            try { return await _cotizacion.ObtenerAsync(); }
            catch (InvalidOperationException ex) { return StatusCode(503, new { message = ex.Message }); }
        }

        // GET: api/Configuracion/publica -> lo mínimo que necesita el punto de venta
        [HttpGet("publica")]
        public async Task<ActionResult<object>> GetPublica()
        {
            var c = await ConfiguracionService.ObtenerAsync(_context);
            return Ok(new { c.CondicionFiscal, c.FacturarPorDefecto, c.ArcaHabilitado, c.RazonSocial, c.RecargoDebito });
        }

        // GET: api/Configuracion
        [HttpGet]
        [Authorize(Roles = Roles.Gestion)]
        public async Task<ActionResult<Configuracion>> Get() => await ConfiguracionService.ObtenerAsync(_context);

        // PUT: api/Configuracion
        [HttpPut]
        [Authorize(Roles = Roles.Gestion)]
        public async Task<ActionResult<Configuracion>> Put([FromBody] Configuracion req)
        {
            // Los datos fiscales se editan en Facturación > Datos fiscales (api/facturacion/datos):
            // acá se guardan la cotización del dólar y el recargo de débito.
            if (!CotizacionService.TiposValidos.Contains(req.TipoDolar))
                return BadRequest(new { message = "Tipo de dólar inválido." });
            if (req.UsarCotizacionManual && !(req.CotizacionManual > 0))
                return BadRequest(new { message = "Ingrese una cotización manual mayor a cero." });
            if (req.RecargoDebito < 0 || req.RecargoDebito > VentaPagosService.RecargoMaximo)
                return BadRequest(new { message = "El recargo de débito debe estar entre 0% y 200%." });

            var c = await ConfiguracionService.ObtenerAsync(_context);
            var tipoAnterior = c.TipoDolar;

            c.RecargoDebito = Math.Round(req.RecargoDebito, 2);

            c.TipoDolar = req.TipoDolar;
            c.UsarCotizacionManual = req.UsarCotizacionManual;
            c.CotizacionManual = req.CotizacionManual;
            if (tipoAnterior != c.TipoDolar)
            {
                // La última cotización guardada era de otro tipo de dólar: no sirve como respaldo
                c.UltimaCotizacion = null;
                c.UltimaCotizacionFecha = null;
            }

            await _context.SaveChangesAsync();
            _cotizacion.LimpiarCache(tipoAnterior);
            _cotizacion.LimpiarCache(c.TipoDolar);
            return c;
        }
    }
}

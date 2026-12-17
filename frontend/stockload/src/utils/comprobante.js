import { formatMoney, formatFechaHora, labelMedioPago } from './format';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Estilos de ticket para impresora térmica de 80 mm (72 mm imprimibles).
 * Letra sin serifa, grande y en negrita: en papel térmico el trazo fino (Courier) sale gris y cuesta leerlo.
 * El ticket de la factura (TicketFactura.jsx) usa los mismos criterios.
 */
export const ESTILOS_TICKET = `
    @page { size: 80mm auto; margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; background: #fff; }
    .ticket {
        width: 72mm; margin: 0 auto; padding: 3mm 2mm 6mm;
        font-family: Arial, Helvetica, sans-serif; font-size: 14px; font-weight: 600;
        line-height: 1.3; color: #000;
    }
    .c { text-align: center; }
    .r { text-align: right; white-space: nowrap; }
    .negocio { font-size: 20px; font-weight: 900; text-align: center; letter-spacing: .5px; }
    .titulo { font-size: 22px; font-weight: 900; text-align: center; margin-top: 2px; }
    .aviso { font-size: 13px; font-weight: 700; text-align: center; border: 2px solid #000; padding: 2px 4px; margin: 4px 0; }
    .grande { font-size: 16px; font-weight: 800; }
    .chico { font-size: 12px; font-weight: 600; }
    .seccion { font-size: 12px; font-weight: 900; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 2px; }
    .sep { border: 0; border-top: 2px solid #000; margin: 6px 0; }
    .sep-fino { border: 0; border-top: 1px dashed #000; margin: 5px 0; }
    .fila { display: flex; justify-content: space-between; gap: 8px; }
    .item { margin-bottom: 5px; }
    .item-nombre { font-weight: 800; }
    .total { display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: 8px; font-size: 22px; font-weight: 900; margin: 4px 0; }
    .total span:last-child { margin-left: auto; }
`;

/**
 * Ticket sin validez fiscal de una venta, para la tiquetera de 80 mm.
 *   tipo = 'presupuesto' → "PRESUPUESTO": precios y total, sin datos de pago.
 *   tipo = 'venta'       → "COMPROBANTE DE VENTA": incluye medio de pago y lo cobrado.
 * Ambos aclaran "No válido como factura".
 */
export const imprimirComprobante = (venta, config = {}, tipo = 'venta') => {
    const m = venta.moneda;
    const esPresupuesto = tipo === 'presupuesto';
    const esSena = !esPresupuesto && venta.estado === 'Reservada';
    const titulo = esPresupuesto ? 'PRESUPUESTO' : esSena ? 'COMPROBANTE DE SEÑA' : 'COMPROBANTE DE VENTA';
    const pagos = venta.pagos || [];
    const recargo = esPresupuesto ? 0 : Number(venta.recargo || 0);
    // El presupuesto muestra el precio sin recargos de tarjeta
    const totalMostrado = esPresupuesto ? Number(venta.total || 0) - Number(venta.recargo || 0) : Number(venta.total || 0);

    const detallePagos = pagos.length === 0
        ? `<div class="fila grande"><span>Pago</span><span>${esc(labelMedioPago(venta.medioPago))} (${m})</span></div>`
        : `<div class="seccion">Pagos</div>` + pagos.map(p => `
            <div class="fila"><span>${esc(labelMedioPago(p.medio))}${p.cuotas > 1 ? ` (${p.cuotas} cuotas)` : ''}</span><span class="r">${formatMoney(p.monto + p.recargo, m)}</span></div>
            ${pagos.length > 1 || esSena ? `<div class="chico">${formatFechaHora(p.fecha)}</div>` : ''}`).join('');

    const saldo = esSena ? `
        <hr class="sep-fino">
        <div class="fila grande"><span>Pagado</span><span>${formatMoney(pagos.reduce((s, p) => s + p.monto + p.recargo, 0), m)}</span></div>
        <div class="total"><span>SALDO</span><span>${formatMoney(venta.saldo, m)}</span></div>
        <div class="c chico">El producto queda reservado hasta completar el pago.</div>` : '';
    const numero = `N° ${String(venta.id).padStart(6, '0')}`;

    const items = venta.items.map(i => `
        <div class="item">
            <div class="item-nombre">${esc(i.descripcion)}</div>
            ${i.sku ? `<div class="chico">Cód. ${esc(i.sku)}</div>` : ''}
            <div class="fila"><span>${i.cantidad} x ${formatMoney(i.precioUnitario, m)}</span><span class="r">${formatMoney(i.precioUnitario * i.cantidad, m)}</span></div>
            ${i.descuento > 0 ? `<div class="fila"><span>Descuento${i.descuentoMotivo ? ` (${esc(i.descuentoMotivo)})` : ''}</span><span class="r">-${formatMoney(i.descuento, m)}</span></div>` : ''}
        </div>`).join('');

    const cliente = venta.clienteNombre || venta.clienteDocNro
        ? `<div class="seccion">Cliente</div>
           ${venta.clienteNombre ? `<div class="grande">${esc(venta.clienteNombre)}</div>` : ''}
           ${venta.clienteDocNro ? `<div>${esc(venta.clienteDocTipo || 'Doc.')}: ${esc(venta.clienteDocNro)}</div>` : ''}
           <hr class="sep">`
        : '';

    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${titulo} ${esc(numero)}</title>
    <style>${ESTILOS_TICKET}</style></head><body><div class="ticket">
        <div class="negocio">${esc(config.razonSocial || 'MarcelÖ Chavan')}</div>
        ${config.domicilioComercial ? `<div class="c chico">${esc(config.domicilioComercial)}</div>` : ''}
        ${config.cuit ? `<div class="c chico">CUIT ${esc(config.cuit)}</div>` : ''}
        <hr class="sep">
        <div class="titulo">${titulo}</div>
        <div class="aviso">NO VÁLIDO COMO FACTURA</div>
        <div class="fila grande"><span>${esc(numero)}</span><span>${formatFechaHora(venta.fecha)}</span></div>
        <hr class="sep">
        ${cliente}
        <div class="seccion">Detalle</div>
        ${items}
        <hr class="sep">
        ${venta.descuento > 0 ? `
            <div class="fila"><span>Subtotal</span><span class="r">${formatMoney(venta.subtotal, m)}</span></div>
            <div class="fila"><span>Descuentos</span><span class="r">-${formatMoney(venta.descuento, m)}</span></div>
            <hr class="sep-fino">` : ''}
        ${recargo > 0 ? `<div class="fila"><span>Recargo tarjeta</span><span class="r">+${formatMoney(recargo, m)}</span></div>` : ''}
        <div class="total"><span>TOTAL</span><span>${formatMoney(totalMostrado, m)}</span></div>
        ${m === 'USD' ? `<div class="fila chico"><span>Equivale a (dólar ${formatMoney(venta.cotizacion)})</span><span class="r">${formatMoney(totalMostrado * venta.cotizacion)}</span></div>` : ''}
        ${esPresupuesto
            ? `<hr class="sep"><div class="c chico">Precios sujetos a disponibilidad de stock${m === 'USD' || venta.items.some(i => i.monedaLista === 'USD') ? ' y a la cotización del dólar del día' : ''}. Pagando con tarjeta puede aplicarse un recargo.</div>`
            : `<hr class="sep">${detallePagos}${saldo}`}
        <hr class="sep">
        <div class="c grande">¡Gracias por su ${esPresupuesto ? 'consulta' : 'compra'}!</div>
    </div>
    <script>window.onload = () => { window.print(); }</script>
    </body></html>`;

    const w = window.open('', '_blank', 'width=420,height=760');
    if (!w) {
        alert('El navegador bloqueó la ventana de impresión. Habilite las ventanas emergentes.');
        return;
    }
    w.document.write(html);
    w.document.close();
};

/** Ticket del vale a favor (para entregarle al cliente su código y saldo). */
export const imprimirVale = (vale, venta = {}, config = {}) => {
    const m = vale.moneda || venta.moneda || 'ARS';
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Vale ${esc(vale.codigo)}</title>
    <style>${ESTILOS_TICKET}</style></head><body><div class="ticket">
        <div class="negocio">${esc(config.razonSocial || 'MarcelÖ Chavan')}</div>
        ${config.domicilioComercial ? `<div class="c chico">${esc(config.domicilioComercial)}</div>` : ''}
        <hr class="sep">
        <div class="titulo">VALE A FAVOR</div>
        <div class="aviso">NO VÁLIDO COMO FACTURA</div>
        <div class="c" style="font-size:30px;font-weight:900;letter-spacing:2px;margin:6px 0">${esc(vale.codigo)}</div>
        <div class="fila grande"><span>Fecha</span><span>${formatFechaHora(new Date())}</span></div>
        ${vale.clienteNombre ? `<div class="fila"><span>Cliente</span><span>${esc(vale.clienteNombre)}</span></div>` : ''}
        ${venta.id ? `<div class="fila"><span>Por devolución de la venta</span><span>N° ${String(venta.id).padStart(6, '0')}</span></div>` : ''}
        <hr class="sep">
        <div class="total"><span>SALDO</span><span>${formatMoney(vale.saldo, m)}</span></div>
        <hr class="sep">
        <div class="c chico">Presentá este código para usarlo como pago en tu próxima compra.</div>
    </div>
    <script>window.onload = () => { window.print(); }</script>
    </body></html>`;

    const w = window.open('', '_blank', 'width=420,height=600');
    if (!w) {
        alert('El navegador bloqueó la ventana de impresión. Habilite las ventanas emergentes.');
        return;
    }
    w.document.write(html);
    w.document.close();
};

const TITULOS_MOVIMIENTO = {
    Ingreso: 'COMPROBANTE DE INGRESO',
    Gasto: 'COMPROBANTE DE EGRESO',
    Rendicion: 'RENDICIÓN DE CAJA',
    Devolucion: 'DEVOLUCIÓN A CLIENTE',
};

/** Abre la ventana de impresión enseguida (en el clic), para que el navegador no la bloquee mientras se guarda. */
export const abrirVentanaImpresion = () => window.open('', '_blank', 'width=420,height=600');

/**
 * Comprobante interno de un movimiento de caja (ingreso, egreso, rendición o devolución),
 * con línea de firma. Si se pasa una ventana ya abierta, se imprime en ella.
 */
export const imprimirMovimiento = (m, config = {}, ventana = null) => {
    const titulo = TITULOS_MOVIMIENTO[m.tipo] || 'MOVIMIENTO DE CAJA';
    const esSalida = m.tipo !== 'Ingreso';
    const medio = m.medioPago === 'Combinado'
        ? `<div class="fila"><span>Efectivo</span><span class="r">${formatMoney(m.montoEfectivo, m.moneda)}</span></div>
           <div class="fila"><span>Transferencia</span><span class="r">${formatMoney(m.montoTransferencia, m.moneda)}</span></div>`
        : `<div class="fila"><span>Medio</span><span class="r">${esc(m.medioPago || 'Efectivo')}</span></div>`;
    const firma = m.tipo === 'Rendicion' ? `Recibí conforme${m.recibidoPor ? `: ${esc(m.recibidoPor)}` : ''}`
        : m.tipo === 'Ingreso' ? 'Entregó' : 'Recibió';

    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${titulo} N° ${m.id}</title>
    <style>${ESTILOS_TICKET} .firma { margin-top: 28px; border-top: 1px solid #000; padding-top: 3px; text-align: center; font-size: 12px; }</style></head><body><div class="ticket">
        <div class="negocio">${esc(config.razonSocial || 'MarcelÖ Chavan')}</div>
        <hr class="sep">
        <div class="titulo">${titulo}</div>
        <div class="aviso">COMPROBANTE INTERNO · NO VÁLIDO COMO FACTURA</div>
        <div class="c grande">N° ${String(m.id).padStart(6, '0')}</div>
        <div class="c">${formatFechaHora(m.fecha)}</div>
        <hr class="sep">
        <div class="seccion">Concepto</div>
        <div class="grande">${esc(m.concepto)}</div>
        ${m.recibidoPor ? `<div>Recibe: ${esc(m.recibidoPor)}</div>` : ''}
        <hr class="sep">
        ${medio}
        <hr class="sep-fino">
        <div class="total"><span>${esSalida ? 'EGRESO' : 'INGRESO'}</span><span>${esSalida ? '-' : '+'}${formatMoney(m.monto, m.moneda)}</span></div>
        <hr class="sep">
        <div class="chico">Registró: ${esc(m.usuario)}</div>
        <div class="firma">${firma}</div>
    </div>
    <script>window.onload = () => { window.print(); }</script>
    </body></html>`;

    const w = ventana || abrirVentanaImpresion();
    if (!w) {
        alert('El navegador bloqueó la ventana de impresión. Habilite las ventanas emergentes.');
        return;
    }
    w.document.write(html);
    w.document.close();
};

import React from 'react';
import { formatFecha, formatMoney } from '../utils/format';
import { datosTicket } from '../utils/factura';

// Letra sin serifa, grande y en negrita: en papel térmico el trazo fino (Courier) sale gris y cuesta leerlo.
const BASE = { fontFamily: 'Arial, Helvetica, sans-serif', fontSize: 14, fontWeight: 600, lineHeight: 1.3, color: '#000', background: '#fff' };

const Separador = ({ fino }) => (
    <div style={{ borderTop: fino ? '1px dashed #000' : '2px solid #000', margin: fino ? '5px 0' : '7px 0' }} />
);

const Seccion = ({ children }) => (
    <div style={{ fontSize: 12, fontWeight: 900, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 2 }}>{children}</div>
);

const Fila = ({ izq, der, estilo }) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, ...estilo }}>
        <span>{izq}</span><span style={{ whiteSpace: 'nowrap', marginLeft: 'auto' }}>{der}</span>
    </div>
);

/**
 * Ticket de la factura (80 mm). Se usa en la vista previa y, copiado a document.body,
 * para imprimir en la tiquetera. Siempre en blanco y negro.
 */
const TicketFactura = ({ comprobante: c, qr }) => {
    const t = datosTicket(c);
    const [codigo, numero, fecha, ...resto] = t.cabecera;

    return (
        <div style={BASE}>
            {c.esPrueba && (
                <div style={{ border: '3px solid #000', textAlign: 'center', fontWeight: 900, fontSize: 15, padding: '4px 2px', marginBottom: 8 }}>
                    COMPROBANTE DE PRUEBA<br />SIN VALIDEZ FISCAL
                </div>
            )}

            {/* Emisor */}
            <div style={{ textAlign: 'center' }}>
                <div style={{ fontWeight: 900, fontSize: 20, letterSpacing: 0.5 }}>{c.emisor?.razonSocial}</div>
                {t.emisor.map((l, i) => <div key={i} style={{ fontSize: 12 }}>{l}</div>)}
            </div>
            <Separador />

            {/* Tipo y número */}
            <div style={{ textAlign: 'center' }}>
                <div style={{ fontWeight: 900, fontSize: 24 }}>{t.titulo}</div>
                <div style={{ fontSize: 12 }}>{codigo}</div>
                <div style={{ fontWeight: 900, fontSize: 18, margin: '2px 0' }}>{numero}</div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{fecha}</div>
                {resto.map((l, i) => <div key={i} style={{ fontWeight: 800 }}>{l}</div>)}
            </div>
            <Separador />

            {/* Cliente */}
            <Seccion>Cliente</Seccion>
            {t.receptor.map((l, i) => (
                <div key={i} style={i === 0 ? { fontWeight: 800, fontSize: 15 } : undefined}>{l}</div>
            ))}
            <Separador />

            {/* Detalle */}
            <Seccion>Detalle</Seccion>
            {c.items.map((it, i) => (
                <div key={i} style={{ marginBottom: 5 }}>
                    <div style={{ fontWeight: 800 }}>{it.descripcion}</div>
                    <Fila izq={`${it.cantidad} x ${formatMoney(it.precioUnitario)}`} der={formatMoney(it.precioUnitario * it.cantidad)} />
                    {it.descuento > 0 && <Fila izq="Descuento" der={`-${formatMoney(it.descuento)}`} />}
                </div>
            ))}
            {c.descuentoGeneral > 0 && (
                <>
                    <Separador fino />
                    <Fila izq="Descuento general" der={`-${formatMoney(c.descuentoGeneral)}`} />
                </>
            )}
            {c.recargo > 0 && (
                <>
                    <Separador fino />
                    <Fila izq="Recargo financiación tarjeta" der={`+${formatMoney(c.recargo)}`} />
                </>
            )}
            <Separador />
            <Fila izq="TOTAL" der={formatMoney(c.total)} estilo={{ fontSize: 22, fontWeight: 900, margin: '4px 0', flexWrap: 'wrap' }} />
            <Separador />

            {/* Autorización ARCA */}
            <div style={{ textAlign: 'center' }}>
                {qr && <img src={qr} alt="Código QR de ARCA" style={{ width: '38mm', height: '38mm', margin: '6px auto', display: 'block', imageRendering: 'pixelated' }} />}
                <div style={{ fontWeight: 900, fontSize: 15 }}>CAE N° {c.cae}</div>
                <div style={{ fontWeight: 700 }}>Vto. CAE: {formatFecha(c.caeVencimiento)}</div>
                <div style={{ fontSize: 12, marginTop: 2 }}>Comprobante autorizado por ARCA</div>
                {c.emisor?.mensajePie && (
                    <>
                        <Separador />
                        <div style={{ fontWeight: 800, fontSize: 16 }}>{c.emisor.mensajePie}</div>
                    </>
                )}
            </div>
        </div>
    );
};

export default TicketFactura;

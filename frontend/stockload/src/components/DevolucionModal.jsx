import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeftRight, Banknote, CheckCircle2, Minus, Plus, Printer, Ticket, X } from 'lucide-react';
import Button from './Button';
import { fieldClass, labelClass } from './selectStyles';
import { apiFetch, API_URL } from '../utils/api';
import { formatMoney, leerError, round2 } from '../utils/format';
import { imprimirVale } from '../utils/comprobante';

const MOTIVOS = ['Cambio por otro modelo', 'Falla / defecto', 'No le gustó', 'Talle / medida', 'Regalo repetido'];

const DESTINOS = [
    { value: 'cambio', label: 'Cambio por otro producto', icon: ArrowLeftRight, ayuda: 'Se genera un vale y se abre una venta nueva con ese saldo a favor.' },
    { value: 'vale', label: 'Vale a favor', icon: Ticket, ayuda: 'El cliente se lleva un vale con código para usar en otra compra.' },
    { value: 'dinero', label: 'Devolver el dinero', icon: Banknote, ayuda: 'Sale de la caja abierta, en efectivo o por transferencia.' },
];

/**
 * Devolución de productos de una venta pagada: el stock vuelve al inventario y el cliente recibe
 * el valor en dinero, en un vale o lo usa para un cambio. Si la venta estaba facturada, se emite
 * automáticamente una Nota de Crédito C por lo devuelto.
 */
const DevolucionModal = ({ venta, config, onClose, onRegistrada }) => {
    const navigate = useNavigate();
    const m = venta.moneda;
    const [cantidades, setCantidades] = useState({});   // { ventaItemId: unidades a devolver }
    const [motivo, setMotivo] = useState('');
    const [destino, setDestino] = useState('cambio');
    const [medio, setMedio] = useState('Efectivo');
    const [cliente, setCliente] = useState(venta.clienteNombre || '');
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState('');
    const [resultado, setResultado] = useState(null);

    // Valor estimado (el definitivo lo calcula el servidor): precio pagado con descuentos, sin recargo de tarjeta
    const sumaLineas = venta.items.reduce((s, i) => s + i.subtotal, 0);
    const factor = sumaLineas > 0 ? (venta.subtotal - venta.descuento) / sumaLineas : 0;
    const lineas = useMemo(() => venta.items.map(i => ({
        ...i,
        disponible: i.cantidad - (i.cantidadDevuelta || 0),
        valorUnitario: round2(i.subtotal * factor / i.cantidad),
    })), [venta.items, factor]);
    const total = round2(lineas.reduce((s, l) => s + (cantidades[l.id] || 0) * l.valorUnitario, 0));
    const facturada = venta.facturaEstado === 'Emitida';

    const cambiar = (l, delta) => setCantidades(c => ({ ...c, [l.id]: Math.max(0, Math.min(l.disponible, (c[l.id] || 0) + delta)) }));

    const registrar = async () => {
        setError('');
        const items = Object.entries(cantidades).filter(([, c]) => c > 0).map(([id, c]) => ({ ventaItemId: Number(id), cantidad: c }));
        if (items.length === 0) return setError('Elegí qué productos devuelve el cliente.');
        if (!motivo.trim()) return setError('Indicá el motivo.');
        if (destino !== 'dinero' && !cliente.trim()) return setError('Indicá el nombre del cliente para el vale.');

        setGuardando(true);
        const res = await apiFetch(`${API_URL}/ventas/${venta.id}/devoluciones`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                items,
                motivo: destino === 'cambio' && !motivo.toLowerCase().includes('cambio') ? `Cambio: ${motivo}` : motivo,
                destino: destino === 'dinero' ? 'Reintegro' : 'Vale',
                medioReintegro: destino === 'dinero' ? medio : null,
                clienteNombre: cliente.trim() || null,
            })
        });
        setGuardando(false);
        if (!res.ok) return setError(await leerError(res, 'No se pudo registrar la devolución'));

        const r = await res.json();
        onRegistrada?.();
        if (destino === 'cambio' && r.vale) {
            navigate('/ventas/nueva', { state: { cambio: { vale: { codigo: r.vale.codigo, saldo: r.vale.saldo, clienteNombre: r.vale.clienteNombre }, ventaOrigenId: venta.id } } });
            return;
        }
        setResultado(r);
    };

    return (
        <div className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4" onClick={e => { e.stopPropagation(); onClose(); }}>
            <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-xl border border-jewelry-gray bg-jewelry-darker" onClick={e => e.stopPropagation()}>
                <div className="flex items-start justify-between p-5 border-b border-jewelry-gray">
                    <div>
                        <h3 className="text-lg font-display font-semibold text-jewelry-light">Devolución / cambio · Venta #{venta.id}</h3>
                        <p className="text-sm text-jewelry-light/60">El stock de lo devuelto vuelve al inventario.</p>
                    </div>
                    <button onClick={onClose} className="text-jewelry-light/50 hover:text-jewelry-light"><X size={20} /></button>
                </div>

                {resultado ? (
                    <div className="p-6 text-center space-y-4">
                        <CheckCircle2 className="mx-auto text-emerald-400" size={44} />
                        <p className="text-lg text-jewelry-light">Devolución registrada por {formatMoney(resultado.total, m)}</p>
                        {resultado.vale ? (
                            <div className="rounded-lg bg-sky-500/10 border border-sky-500/20 p-3 text-sky-300">
                                Vale a favor <strong className="text-lg">{resultado.vale.codigo}</strong> por {formatMoney(resultado.vale.saldo, m)}.
                                <p className="text-xs mt-1">Se usa en Nueva Venta eligiendo el medio de pago "Vale a favor".</p>
                            </div>
                        ) : (
                            <p className="text-sm text-jewelry-light/70">Se devolvió el dinero {resultado.medioReintegro === 'Efectivo' ? 'en efectivo (salió de la caja)' : 'por transferencia'}.</p>
                        )}
                        {resultado.notaCreditoId && <p className="text-sm text-emerald-400">Se emitió la Nota de Crédito C en ARCA por lo devuelto.</p>}
                        <div className="flex justify-center gap-2">
                            {resultado.vale && (
                                <Button variant="outline" onClick={() => imprimirVale(resultado.vale, venta, config)} className="gap-1.5"><Printer size={15} /> Imprimir vale</Button>
                            )}
                            <Button onClick={onClose}>Listo</Button>
                        </div>
                    </div>
                ) : (
                    <div className="p-5 space-y-4 text-sm">
                        <div>
                            <label className={labelClass}>¿Qué devuelve?</label>
                            <div className="space-y-2">
                                {lineas.map(l => (
                                    <div key={l.id} className={`flex items-center justify-between gap-3 rounded-md border p-2 ${l.disponible === 0 ? 'border-jewelry-gray/40 opacity-50' : 'border-jewelry-gray'}`}>
                                        <div className="min-w-0">
                                            <p className="text-jewelry-light truncate">{l.descripcion}</p>
                                            <p className="text-xs text-jewelry-light/50">
                                                Vendidas {l.cantidad}{l.cantidadDevuelta > 0 && ` · ya devueltas ${l.cantidadDevuelta}`} · {formatMoney(l.valorUnitario, m)} c/u
                                            </p>
                                        </div>
                                        {l.disponible > 0 ? (
                                            <div className="flex items-center h-9 rounded-md border border-jewelry-gray">
                                                <button className="px-2.5 h-full text-jewelry-light/60 hover:text-jewelry-gold" onClick={() => cambiar(l, -1)} aria-label="Menos"><Minus size={14} /></button>
                                                <span className="w-8 text-center">{cantidades[l.id] || 0}</span>
                                                <button className="px-2.5 h-full text-jewelry-light/60 hover:text-jewelry-gold" onClick={() => cambiar(l, 1)} aria-label="Más"><Plus size={14} /></button>
                                            </div>
                                        ) : <span className="text-xs text-jewelry-light/40">Devuelto</span>}
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div>
                            <label className={labelClass}>Motivo</label>
                            <input className={fieldClass} value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Ej. Cambio por otro modelo" list="motivos-devolucion" />
                            <datalist id="motivos-devolucion">{MOTIVOS.map(x => <option key={x} value={x} />)}</datalist>
                        </div>

                        <div>
                            <label className={labelClass}>¿Qué recibe el cliente?</label>
                            <div className="grid gap-2">
                                {DESTINOS.map(d => (
                                    <button key={d.value} onClick={() => setDestino(d.value)}
                                        className={`text-left rounded-md border p-2.5 flex gap-2.5 ${destino === d.value ? 'border-jewelry-gold bg-jewelry-gold/10' : 'border-jewelry-gray hover:border-jewelry-gold/50'}`}>
                                        <d.icon size={18} className={destino === d.value ? 'text-jewelry-gold mt-0.5' : 'text-jewelry-light/50 mt-0.5'} />
                                        <span>
                                            <span className={`block ${destino === d.value ? 'text-jewelry-gold' : 'text-jewelry-light'}`}>{d.label}</span>
                                            <span className="block text-xs text-jewelry-light/50">{d.ayuda}</span>
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        {destino === 'dinero' ? (
                            <div className="grid grid-cols-2 gap-2">
                                {['Efectivo', 'Transferencia'].map(x => (
                                    <button key={x} onClick={() => setMedio(x)}
                                        className={`h-9 rounded-md border ${medio === x ? 'border-jewelry-gold text-jewelry-gold bg-jewelry-gold/10' : 'border-jewelry-gray text-jewelry-light/70'}`}>{x}</button>
                                ))}
                            </div>
                        ) : (
                            <input className={fieldClass} value={cliente} onChange={e => setCliente(e.target.value)} placeholder="Cliente: nombre y teléfono (para el vale)" />
                        )}

                        {facturada && (
                            <p className="text-xs text-amber-400">La venta está facturada: se emitirá automáticamente una Nota de Crédito C en ARCA por el importe devuelto.</p>
                        )}

                        <div className="flex justify-between items-center border-t border-jewelry-gray pt-3">
                            <span className="text-jewelry-light/70">Valor de lo devuelto</span>
                            <span className="text-xl font-semibold text-jewelry-light">{formatMoney(total, m)}</span>
                        </div>
                        {venta.recargo > 0 && <p className="text-xs text-jewelry-light/40">No incluye el recargo de tarjeta que pagó en la compra.</p>}
                        {error && <p className="text-red-400">{error}</p>}
                        <Button className="w-full" onClick={registrar} isLoading={guardando} disabled={guardando || total <= 0}>
                            {destino === 'cambio' ? 'Registrar y elegir producto nuevo' : 'Registrar devolución'}
                        </Button>
                    </div>
                )}
            </div>
        </div>
    );
};

export default DevolucionModal;

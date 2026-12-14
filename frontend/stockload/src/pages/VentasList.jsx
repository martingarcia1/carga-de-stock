import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, FileText, Loader2, Plus, Printer, X, Ban, Wallet, Undo2, Ticket } from 'lucide-react';
import DevolucionModal from '../components/DevolucionModal';
import ValesModal from '../components/ValesModal';
import PagosEditor from '../components/PagosEditor';
import { PAGO_VACIO, resolverPagos } from '../utils/pagos';
import { Card, CardContent } from '../components/Card';
import Button from '../components/Button';
import { fieldClass, labelClass } from '../components/selectStyles';
import { apiFetch, API_URL } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import {
    ESTADOS_FACTURA, formatFechaHora, formatMoney, hoyISO, labelMedioPago, leerError, letraComprobante
} from '../utils/format';
import { imprimirComprobante } from '../utils/comprobante';
import FacturarModal from '../components/FacturarModal';
import ComprobanteModal from '../components/ComprobanteModal';

const EstadoFactura = ({ venta }) => {
    if (venta.anulada) return <span className="px-2 py-0.5 rounded text-xs bg-red-500/10 text-red-400">Anulada</span>;
    if (venta.estado === 'Reservada')
        return <span className="px-2 py-0.5 rounded text-xs whitespace-nowrap bg-amber-500/10 text-amber-400">Seña · debe {formatMoney(venta.saldo, venta.moneda)}</span>;
    const e = ESTADOS_FACTURA[venta.facturaEstado] || ESTADOS_FACTURA.NoSolicitada;
    const letra = letraComprobante(venta.tipoComprobante);
    return <span className={`px-2 py-0.5 rounded text-xs whitespace-nowrap ${e.className}`}>{e.label}{letra && venta.facturaEstado !== 'NoSolicitada' ? ` ${letra}` : ''}</span>;
};

/** Cobro del saldo de una seña (uno o varios medios de pago). Al completarlo se descuenta el stock. */
const CobrarSaldo = ({ venta, onClose, onCobrada }) => {
    const [pagos, setPagos] = useState([PAGO_VACIO]);
    const [recargoDebito, setRecargoDebito] = useState(0);
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState('');
    const m = venta.moneda;
    const cobro = resolverPagos(pagos, venta.saldo, recargoDebito, true);

    useEffect(() => {
        apiFetch(`${API_URL}/configuracion/publica`).then(async r => r.ok && setRecargoDebito((await r.json()).recargoDebito || 0));
    }, []);

    const cobrar = async () => {
        setError('');
        if (cobro.excedido) return setError('Los pagos superan el saldo.');
        if (cobro.payload.length === 0) return setError('Indicá cuánto paga el cliente.');
        setGuardando(true);
        const res = await apiFetch(`${API_URL}/ventas/${venta.id}/pagos`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pagos: cobro.payload })
        });
        setGuardando(false);
        if (res.ok) onCobrada(await res.json());
        else setError(await leerError(res));
    };

    return (
        <div className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4" onClick={e => { e.stopPropagation(); onClose(); }}>
            <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl border border-jewelry-gray bg-jewelry-darker p-6 space-y-4" onClick={e => e.stopPropagation()}>
                <div className="flex items-start justify-between">
                    <div>
                        <h3 className="text-lg font-display font-semibold text-jewelry-light">Cobrar saldo · Seña #{venta.id}</h3>
                        <p className="text-sm text-jewelry-light/60">{venta.clienteNombre}</p>
                    </div>
                    <button onClick={onClose} className="text-jewelry-light/50 hover:text-jewelry-light"><X size={20} /></button>
                </div>
                <div className="flex justify-between text-sm">
                    <span className="text-jewelry-light/70">Saldo pendiente</span>
                    <span className="text-lg font-semibold text-amber-400">{formatMoney(venta.saldo, m)}</span>
                </div>
                <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setPagos([{ ...PAGO_VACIO, monto: String(venta.saldo) }])}>Paga todo</Button>
                    <span className="text-xs text-jewelry-light/50 self-center">o cargá un pago parcial</span>
                </div>
                <PagosEditor pagos={pagos} onChange={setPagos} aCubrir={venta.saldo} moneda={m} recargoDebito={recargoDebito} esSena />
                <div className="border-t border-jewelry-gray pt-3 space-y-1 text-sm">
                    {cobro.recargoTotal > 0 && <div className="flex justify-between text-amber-400"><span>Recargo tarjeta</span><span>+{formatMoney(cobro.recargoTotal, m)}</span></div>}
                    <div className="flex justify-between text-base font-semibold text-jewelry-light"><span>Cobra ahora</span><span>{formatMoney(cobro.totalCobrar, m)}</span></div>
                    <div className="flex justify-between text-jewelry-light/70">
                        <span>Queda debiendo</span><span>{cobro.falta > 0 ? formatMoney(cobro.falta, m) : 'Nada: se completa la venta'}</span>
                    </div>
                </div>
                {cobro.falta <= 0 && cobro.cubierto > 0 && (
                    <p className="text-xs text-emerald-400">Al completar el pago se descuenta el stock y la venta queda lista para facturar.</p>
                )}
                {error && <p className="text-sm text-red-400">{error}</p>}
                <Button className="w-full" onClick={cobrar} isLoading={guardando} disabled={guardando || cobro.cubierto <= 0}>Registrar pago</Button>
            </div>
        </div>
    );
};

const DetalleVenta = ({ venta, config, esGestion, onClose, onActualizada }) => {
    const [cobrando, setCobrando] = useState(false);
    const [devolviendo, setDevolviendo] = useState(false);
    const [devoluciones, setDevoluciones] = useState([]);
    const tieneDevoluciones = venta.items.some(i => i.cantidadDevuelta > 0);
    const puedeDevolver = !venta.anulada && venta.estado !== 'Reservada' && venta.items.some(i => i.cantidad > (i.cantidadDevuelta || 0));

    const cargarDevoluciones = useCallback(async () => {
        if (!venta.items.some(i => i.cantidadDevuelta > 0)) return setDevoluciones([]);
        const res = await apiFetch(`${API_URL}/ventas/${venta.id}/devoluciones`);
        if (res.ok) setDevoluciones(await res.json());
    }, [venta]);
    useEffect(() => { cargarDevoluciones(); }, [cargarDevoluciones]);
    const [accion, setAccion] = useState('');
    const [error, setError] = useState('');
    const [motivoAnulacion, setMotivoAnulacion] = useState('');
    const [confirmandoAnular, setConfirmandoAnular] = useState(false);
    const [facturando, setFacturando] = useState(false);
    const [verFactura, setVerFactura] = useState(null); // { comprobante } | { ventaId }
    const m = venta.moneda;

    const recargar = async () => {
        const res = await apiFetch(`${API_URL}/ventas/${venta.id}`);
        if (res.ok) onActualizada(await res.json());
    };

    const anular = async () => {
        if (!motivoAnulacion.trim()) return setError('Indique el motivo de la anulación.');
        setAccion('anular'); setError('');
        const res = await apiFetch(`${API_URL}/ventas/${venta.id}/anular`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ motivo: motivoAnulacion })
        });
        setAccion('');
        if (res.ok) { onActualizada(await res.json()); setConfirmandoAnular(false); }
        else setError(await leerError(res));
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
            <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-jewelry-gray bg-jewelry-darker" onClick={e => e.stopPropagation()}>
                <div className="flex items-start justify-between p-6 border-b border-jewelry-gray">
                    <div>
                        <h3 className="text-xl font-display font-semibold text-jewelry-light">Venta #{venta.id}</h3>
                        <p className="text-sm text-jewelry-light/60">{formatFechaHora(venta.fecha)} · {venta.usuario}</p>
                    </div>
                    <button onClick={onClose} className="text-jewelry-light/50 hover:text-jewelry-light"><X size={20} /></button>
                </div>

                <div className="p-6 space-y-5 text-sm">
                    <table className="w-full">
                        <thead className="text-xs uppercase text-jewelry-light/50">
                            <tr><th className="text-left pb-2">Producto</th><th className="text-right pb-2">Lista</th><th className="text-right pb-2">Desc.</th><th className="text-right pb-2">Subtotal</th></tr>
                        </thead>
                        <tbody className="divide-y divide-jewelry-gray/50">
                            {venta.items.map(i => (
                                <tr key={i.id}>
                                    <td className="py-2">
                                        <p className="text-jewelry-light">
                                            {i.cantidad} × {i.descripcion}
                                            {i.cantidadDevuelta > 0 && <span className="ml-2 px-1.5 py-0.5 rounded text-[11px] bg-sky-500/10 text-sky-300">{i.cantidadDevuelta} devuelta{i.cantidadDevuelta > 1 ? 's' : ''}</span>}
                                        </p>
                                        <p className="text-xs text-jewelry-light/50">
                                            {i.sku} {i.monedaLista !== m && <>· lista {formatMoney(i.precioLista, i.monedaLista)}</>}
                                            {i.descuentoMotivo && <> · <span className="text-jewelry-gold">{i.descuentoMotivo}</span></>}
                                        </p>
                                    </td>
                                    <td className="py-2 text-right">{formatMoney(i.precioUnitario * i.cantidad, m)}</td>
                                    <td className="py-2 text-right text-jewelry-gold">{i.descuento > 0 ? `−${formatMoney(i.descuento, m)}` : '-'}</td>
                                    <td className="py-2 text-right">{formatMoney(i.subtotal, m)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>

                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1 text-jewelry-light/70">
                            <p>Pago: <span className="text-jewelry-light">{labelMedioPago(venta.medioPago)} ({m})</span></p>
                            {venta.pagos?.length > 0 && (
                                <div className="rounded-md border border-jewelry-gray/60 p-2 space-y-1">
                                    {venta.pagos.map(p => (
                                        <div key={p.id} className="text-xs">
                                            <div className="flex justify-between gap-2">
                                                <span className="text-jewelry-light">{labelMedioPago(p.medio)}{p.cuotas > 1 && ` · ${p.cuotas} cuotas`}</span>
                                                <span className="text-jewelry-light">{formatMoney(p.monto + p.recargo, m)}</span>
                                            </div>
                                            <div className="text-jewelry-light/50">
                                                {formatFechaHora(p.fecha)}{p.recargo > 0 && ` · incluye recargo ${p.recargoPorcentaje}% (${formatMoney(p.recargo, m)})`}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                            <p>Cotización: <span className="text-jewelry-light">{formatMoney(venta.cotizacion)}</span></p>
                            {venta.descuentoGeneral > 0 && <p>Desc. general: <span className="text-jewelry-gold">−{formatMoney(venta.descuentoGeneral, m)}</span></p>}
                            {venta.descuentoMotivo && <p>Motivo desc.: <span className="text-jewelry-light">{venta.descuentoMotivo}</span></p>}
                            {(venta.clienteNombre || venta.clienteDocNro) && (
                                <p>Cliente: <span className="text-jewelry-light">{venta.clienteNombre} {venta.clienteDocNro && `(${venta.clienteDocTipo} ${venta.clienteDocNro})`}</span></p>
                            )}
                            {venta.observaciones && <p>Obs.: <span className="text-jewelry-light">{venta.observaciones}</span></p>}
                        </div>
                        <div className="space-y-1 text-right">
                            <p className="text-jewelry-light/70">Subtotal {formatMoney(venta.subtotal, m)}</p>
                            {venta.descuento > 0 && <p className="text-jewelry-gold">Descuentos −{formatMoney(venta.descuento, m)}</p>}
                            {venta.recargo > 0 && <p className="text-amber-400">Recargo tarjeta +{formatMoney(venta.recargo, m)}</p>}
                            <p className="text-xl font-semibold text-jewelry-light">{formatMoney(venta.total, m)}</p>
                            {m === 'USD' && <p className="text-xs text-jewelry-light/50">≈ {formatMoney(venta.totalArs)}</p>}
                        </div>
                    </div>

                    {venta.estado === 'Reservada' && !venta.anulada && (
                        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 space-y-1">
                            <p className="text-amber-300 font-medium">Seña: el cliente debe {formatMoney(venta.saldo, m)}</p>
                            <p className="text-xs text-jewelry-light/60">El producto está reservado y el stock se descuenta cuando se complete el pago. Recién ahí se puede facturar.</p>
                        </div>
                    )}

                    <div className="rounded-lg border border-jewelry-gray p-3 space-y-1">
                        <div className="flex items-center gap-2"><span className="text-jewelry-light/70">Facturación:</span> <EstadoFactura venta={venta} /></div>
                        {venta.facturaEstado === 'Emitida' && (
                            <p className="text-jewelry-light/70">
                                Factura {letraComprobante(venta.tipoComprobante)} {String(venta.puntoVenta).padStart(5, '0')}-{String(venta.numeroComprobante).padStart(8, '0')} · CAE {venta.cae}
                            </p>
                        )}
                        {venta.netoGravado != null && venta.tipoComprobante !== 11 && (
                            <p className="text-xs text-jewelry-light/50">Neto {formatMoney(venta.netoGravado)} · IVA {formatMoney(venta.importeIva)}</p>
                        )}
                        {venta.facturaError && !venta.anulada && <p className="text-xs text-amber-400">{venta.facturaError}</p>}
                        {venta.anulada && <p className="text-xs text-red-400">Anulada por {venta.usuarioAnulacion} el {formatFechaHora(venta.fechaAnulacion)}: {venta.motivoAnulacion}</p>}
                    </div>

                    {devoluciones.length > 0 && (
                        <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 space-y-2">
                            <p className="text-sky-300 font-medium">Devoluciones / cambios</p>
                            {devoluciones.map(d => (
                                <div key={d.id} className="text-xs space-y-0.5">
                                    <div className="flex justify-between gap-2">
                                        <span className="text-jewelry-light">{d.items.map(i => `${i.cantidad}× ${i.descripcion}`).join(', ')}</span>
                                        <span className="text-jewelry-light whitespace-nowrap">{formatMoney(d.total, d.moneda)}</span>
                                    </div>
                                    <p className="text-jewelry-light/50">
                                        {formatFechaHora(d.fecha)} · {d.usuario} · {d.motivo} ·{' '}
                                        {d.destino === 'Vale' ? `vale ${d.vale?.codigo}${d.vale?.saldo > 0 ? ` (saldo ${formatMoney(d.vale.saldo, d.moneda)})` : ' (usado)'}` : `devuelto en ${d.medioReintegro?.toLowerCase()}`}
                                        {d.notaCredito && <> · <button className="underline text-emerald-400" onClick={() => setVerFactura({ facturaId: d.notaCreditoId })}>NC {d.notaCredito}</button></>}
                                    </p>
                                </div>
                            ))}
                        </div>
                    )}

                    {confirmandoAnular && (
                        <div className="rounded-lg border border-red-500/30 p-3 space-y-2">
                            <p className="text-red-400">
                                {venta.estado === 'Reservada'
                                    ? 'Se libera la reserva y lo pagado de la seña deja de contar en la caja (se le devuelve al cliente).'
                                    : 'Se devolverá el stock y la venta dejará de contar en la caja.'}
                            </p>
                            <input className={fieldClass} value={motivoAnulacion} onChange={e => setMotivoAnulacion(e.target.value)} placeholder="Motivo de la anulación" autoFocus />
                            <div className="flex gap-2 justify-end">
                                <Button variant="ghost" size="sm" onClick={() => setConfirmandoAnular(false)}>Cancelar</Button>
                                <Button variant="danger" size="sm" onClick={anular} isLoading={accion === 'anular'}>Confirmar anulación</Button>
                            </div>
                        </div>
                    )}

                    {error && <p className="text-sm text-red-400">{error}</p>}
                </div>

                <div className="flex flex-wrap justify-end gap-2 p-4 border-t border-jewelry-gray">
                    {esGestion && !venta.anulada && venta.facturaEstado !== 'Emitida' && !tieneDevoluciones && !confirmandoAnular && (
                        <Button variant="danger" size="sm" onClick={() => setConfirmandoAnular(true)} className="gap-1"><Ban size={14} /> Anular</Button>
                    )}
                    {puedeDevolver && (
                        <Button variant="outline" size="sm" onClick={() => setDevolviendo(true)} className="gap-1"><Undo2 size={14} /> Devolución / cambio</Button>
                    )}
                    {venta.estado === 'Reservada' && !venta.anulada ? (
                        <>
                            <Button size="sm" variant="secondary" onClick={() => imprimirComprobante(venta, config, 'venta')} className="gap-1"><Printer size={14} /> Comprobante de seña</Button>
                            <Button size="sm" onClick={() => setCobrando(true)} className="gap-1"><Wallet size={14} /> Cobrar saldo</Button>
                        </>
                    ) : <>
                    {!venta.anulada && venta.facturaEstado !== 'Emitida' && (
                        <Button variant="outline" size="sm" onClick={() => setFacturando(true)} className="gap-1"><FileText size={14} /> Facturar</Button>
                    )}
                    {venta.facturaEstado === 'Emitida' ? (
                        <Button size="sm" onClick={() => setVerFactura({ ventaId: venta.id })} className="gap-1"><FileText size={14} /> Ver factura</Button>
                    ) : (
                        <>
                            <Button size="sm" variant="secondary" onClick={() => imprimirComprobante(venta, config, 'presupuesto')} className="gap-1"><Printer size={14} /> Presupuesto</Button>
                            <Button size="sm" onClick={() => imprimirComprobante(venta, config, 'venta')} className="gap-1"><Printer size={14} /> Comprobante de venta</Button>
                        </>
                    )}
                    </>}
                </div>
            </div>

            {cobrando && (
                <CobrarSaldo venta={venta} onClose={() => setCobrando(false)}
                    onCobrada={(v) => { setCobrando(false); onActualizada(v); }} />
            )}
            {devolviendo && (
                <DevolucionModal venta={venta} config={config} onClose={() => setDevolviendo(false)} onRegistrada={recargar} />
            )}

            {facturando && (
                <div onClick={e => e.stopPropagation()}>
                    <FacturarModal venta={venta} onClose={() => setFacturando(false)}
                        onFacturada={(c) => { setFacturando(false); setVerFactura({ comprobante: c }); recargar(); }} />
                </div>
            )}
            {verFactura && (
                <div onClick={e => e.stopPropagation()}>
                    <ComprobanteModal {...verFactura} onClose={() => setVerFactura(null)} />
                </div>
            )}
        </div>
    );
};

const VentasList = () => {
    const navigate = useNavigate();
    const { esGestion } = useAuth();
    const [ventas, setVentas] = useState([]);
    const [loading, setLoading] = useState(true);
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [totalItems, setTotalItems] = useState(0);
    const [filtros, setFiltros] = useState({ desde: hoyISO(), hasta: hoyISO(), facturaEstado: '', soloConDescuento: false });
    const [seleccionada, setSeleccionada] = useState(null);
    const [config, setConfig] = useState({});
    const [viendoVales, setViendoVales] = useState(false);

    const cargar = useCallback(async () => {
        setLoading(true);
        const params = new URLSearchParams({ page, pageSize: 20 });
        if (filtros.desde) params.set('desde', filtros.desde);
        if (filtros.hasta) params.set('hasta', filtros.hasta);
        if (filtros.facturaEstado) params.set('facturaEstado', filtros.facturaEstado);
        if (filtros.soloConDescuento) params.set('soloConDescuento', 'true');
        if (filtros.soloSenas) params.set('estado', 'Reservada');
        try {
            const res = await apiFetch(`${API_URL}/ventas?${params}`);
            if (res.ok) {
                const data = await res.json();
                setVentas(data.data || []);
                setTotalPages(data.totalPages || 1);
                setTotalItems(data.totalItems || 0);
            }
        } finally {
            setLoading(false);
        }
    }, [page, filtros]);

    useEffect(() => { cargar(); }, [cargar]);
    useEffect(() => {
        if (esGestion) apiFetch(`${API_URL}/configuracion`).then(async r => r.ok && setConfig(await r.json()));
    }, [esGestion]);

    const setFiltro = (k, v) => { setPage(1); setFiltros(f => ({ ...f, [k]: v })); };

    const actualizarVenta = (v) => {
        setSeleccionada(v);
        setVentas(prev => prev.map(x => x.id === v.id ? v : x));
    };

    return (
        <div className="space-y-6">
            <div className="flex items-end justify-between flex-wrap gap-4">
                <div>
                    <h2 className="text-3xl font-display font-bold text-jewelry-light tracking-tight">Ventas</h2>
                    <p className="text-jewelry-light/60 mt-1">{esGestion ? 'Todas las ventas del local.' : 'Sus ventas registradas.'}</p>
                </div>
                <div className="flex gap-2">
                    <Button variant="outline" onClick={() => setViendoVales(true)} className="gap-2"><Ticket size={18} /> Vales a favor</Button>
                    <Button onClick={() => navigate('/ventas/nueva')} className="gap-2"><Plus size={18} /> Nueva venta</Button>
                </div>
            </div>

            <Card>
                <CardContent className="pt-6 grid grid-cols-2 md:grid-cols-4 gap-4 items-end">
                    <div>
                        <label className={labelClass}>Desde</label>
                        <input type="date" className={fieldClass} value={filtros.desde} onChange={e => setFiltro('desde', e.target.value)} />
                    </div>
                    <div>
                        <label className={labelClass}>Hasta</label>
                        <input type="date" className={fieldClass} value={filtros.hasta} onChange={e => setFiltro('hasta', e.target.value)} />
                    </div>
                    <div>
                        <label className={labelClass}>Facturación</label>
                        <select className={fieldClass} value={filtros.facturaEstado} onChange={e => setFiltro('facturaEstado', e.target.value)}>
                            <option value="">Todas</option>
                            {Object.entries(ESTADOS_FACTURA).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                        </select>
                    </div>
                    <div className="flex flex-col justify-center gap-1 text-sm text-jewelry-light">
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input type="checkbox" className="accent-jewelry-gold" checked={filtros.soloConDescuento} onChange={e => setFiltro('soloConDescuento', e.target.checked)} />
                            Sólo con descuento
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer text-amber-400">
                            <input type="checkbox" className="accent-jewelry-gold" checked={!!filtros.soloSenas} onChange={e => setFiltro('soloSenas', e.target.checked)} />
                            Señas pendientes (todas las fechas)
                        </label>
                    </div>
                </CardContent>
            </Card>

            <Card>
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead className="text-xs uppercase text-jewelry-light/50 border-b border-jewelry-gray">
                            <tr>
                                <th className="px-6 py-4 text-left font-medium">#</th>
                                <th className="px-6 py-4 text-left font-medium">Fecha</th>
                                <th className="px-6 py-4 text-left font-medium">Productos</th>
                                {esGestion && <th className="px-6 py-4 text-left font-medium">Vendedor</th>}
                                <th className="px-6 py-4 text-left font-medium">Pago</th>
                                <th className="px-6 py-4 text-right font-medium">Descuento</th>
                                <th className="px-6 py-4 text-right font-medium">Total</th>
                                <th className="px-6 py-4 text-left font-medium">Factura</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-jewelry-gray/50">
                            {loading ? (
                                <tr><td colSpan={8} className="py-12 text-center text-jewelry-light/50"><Loader2 className="animate-spin inline mr-2" size={16} />Cargando…</td></tr>
                            ) : ventas.length === 0 ? (
                                <tr><td colSpan={8} className="py-12 text-center text-jewelry-light/40">No hay ventas en el período.</td></tr>
                            ) : ventas.map(v => (
                                <tr key={v.id} onClick={() => setSeleccionada(v)} className={`cursor-pointer hover:bg-jewelry-gray/20 ${v.anulada ? 'opacity-50 line-through' : ''}`}>
                                    <td className="px-6 py-3 text-jewelry-light/60">{v.id}</td>
                                    <td className="px-6 py-3 whitespace-nowrap">{formatFechaHora(v.fecha)}</td>
                                    <td className="px-6 py-3 max-w-xs truncate">{v.items.map(i => `${i.cantidad}× ${i.descripcion}`).join(', ')}</td>
                                    {esGestion && <td className="px-6 py-3 text-jewelry-light/70">{v.usuario}</td>}
                                    <td className="px-6 py-3 whitespace-nowrap">{labelMedioPago(v.medioPago)} <span className="text-jewelry-light/40">{v.moneda}</span></td>
                                    <td className="px-6 py-3 text-right text-jewelry-gold whitespace-nowrap">{v.descuento > 0 ? `−${formatMoney(v.descuento, v.moneda)}` : '-'}</td>
                                    <td className="px-6 py-3 text-right font-medium whitespace-nowrap">{formatMoney(v.total, v.moneda)}</td>
                                    <td className="px-6 py-3"><EstadoFactura venta={v} /></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <div className="flex items-center justify-between px-6 py-4 border-t border-jewelry-gray text-sm text-jewelry-light/60">
                    <span>{totalItems} ventas</span>
                    <div className="flex items-center gap-2">
                        <Button variant="ghost" size="icon" disabled={page <= 1} onClick={() => setPage(p => p - 1)}><ChevronLeft size={18} /></Button>
                        <span>{page} / {totalPages || 1}</span>
                        <Button variant="ghost" size="icon" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}><ChevronRight size={18} /></Button>
                    </div>
                </div>
            </Card>

            {viendoVales && <ValesModal config={config} onClose={() => setViendoVales(false)} />}

            {seleccionada && (
                <DetalleVenta venta={seleccionada} config={config} esGestion={esGestion}
                    onClose={() => setSeleccionada(null)} onActualizada={actualizarVenta} />
            )}
        </div>
    );
};

export default VentasList;

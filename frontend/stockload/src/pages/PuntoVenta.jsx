import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Select from 'react-select';
import { AlertTriangle, CheckCircle2, FileText, Loader2, Minus, Plus, Printer, ShoppingBag, Trash2, Wallet } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/Card';
import Button from '../components/Button';
import FacturarModal from '../components/FacturarModal';
import ComprobanteModal from '../components/ComprobanteModal';
import { selectStyles, fieldClass, labelClass } from '../components/selectStyles';
import { apiFetch, API_URL } from '../utils/api';
import useCotizacion from '../hooks/useCotizacion';
import { useAuth } from '../context/AuthContext';
import { convertir, formatMoney, labelMedioPago, leerError, round2 } from '../utils/format';
import { imprimirComprobante } from '../utils/comprobante';
import PagosEditor from '../components/PagosEditor';
import { PAGO_VACIO, pagoConVale, resolverPagos } from '../utils/pagos';

const MOTIVOS_RAPIDOS = ['Pago contado efectivo', 'Cliente frecuente', 'Promoción', 'Producto con detalle'];

/** Input numérico que se edita libremente y confirma el valor al salir del campo o con Enter. */
const MontoInput = ({ value, onCommit, className, ...props }) => {
    const [texto, setTexto] = useState(null);
    const commit = () => {
        if (texto !== null) onCommit(texto);
        setTexto(null);
    };
    return (
        <input type="number" min="0" step="0.01" className={className} {...props}
            value={texto ?? value}
            onChange={e => setTexto(e.target.value)}
            onBlur={commit}
            onKeyDown={e => { if (e.key === 'Enter') commit(); }} />
    );
};

/** Apertura rápida de caja, visible cuando no hay caja abierta. */
const AbrirCajaPanel = ({ onAbierta }) => {
    const [ars, setArs] = useState('');
    const [usd, setUsd] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    const abrir = async () => {
        setSaving(true);
        setError('');
        const res = await apiFetch(`${API_URL}/caja/abrir`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fondoInicialArs: Number(ars || 0), fondoInicialUsd: Number(usd || 0) })
        });
        setSaving(false);
        if (res.ok) onAbierta();
        else setError(await leerError(res, 'No se pudo abrir la caja'));
    };

    return (
        <Card className="border-amber-500/30">
            <CardContent className="pt-6 space-y-4">
                <div className="flex items-start gap-3">
                    <Wallet className="text-amber-400 mt-0.5" size={20} />
                    <div>
                        <p className="font-medium text-jewelry-light">La caja está cerrada</p>
                        <p className="text-sm text-jewelry-light/60">Para registrar ventas, abra la caja indicando el efectivo con el que arranca el día.</p>
                    </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                        <label className={labelClass}>Fondo inicial ARS</label>
                        <input type="number" min="0" step="0.01" className={fieldClass} value={ars} onChange={e => setArs(e.target.value)} placeholder="0" />
                    </div>
                    <div>
                        <label className={labelClass}>Fondo inicial USD</label>
                        <input type="number" min="0" step="0.01" className={fieldClass} value={usd} onChange={e => setUsd(e.target.value)} placeholder="0" />
                    </div>
                    <Button onClick={abrir} isLoading={saving}>Abrir caja</Button>
                </div>
                {error && <p className="text-sm text-red-400">{error}</p>}
            </CardContent>
        </Card>
    );
};

const PuntoVenta = () => {
    const navigate = useNavigate();
    const { esGestion } = useAuth();
    const { cotizacion, error: errorCotizacion } = useCotizacion();
    const cot = cotizacion?.valor;

    const [productos, setProductos] = useState([]);
    const [loadingProductos, setLoadingProductos] = useState(true);
    const [cajaAbierta, setCajaAbierta] = useState(null);
    const [config, setConfig] = useState(null);

    // Carrito: { item, cantidad, descuento (en moneda de cobro), motivo }
    const [lineas, setLineas] = useState([]);
    const [moneda, setMoneda] = useState('ARS');
    // Pagos (uno o varios = combinado). Seña: el cliente paga una parte y el producto queda reservado.
    // Cambio de producto: se llega desde una devolución con el vale a favor listo para usar
    const location = useLocation();
    const cambio = location.state?.cambio || null;   // { vale: { codigo, saldo, clienteNombre }, ventaOrigenId }
    const [pagos, setPagos] = useState(() => (cambio ? [pagoConVale(cambio.vale), PAGO_VACIO] : [PAGO_VACIO]));
    const [valeRestante, setValeRestante] = useState(null);   // saldo que le quedó al cliente en el vale tras la venta
    const [reintegrando, setReintegrando] = useState('');
    const [esSena, setEsSena] = useState(false);
    const [clienteSena, setClienteSena] = useState('');
    const [descuentoGeneral, setDescuentoGeneral] = useState('');
    const [descuentoMotivo, setDescuentoMotivo] = useState('');
    const [observaciones, setObservaciones] = useState('');

    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [ventaCreada, setVentaCreada] = useState(null);
    const [facturando, setFacturando] = useState(false);
    const [factura, setFactura] = useState(null);     // comprobante emitido para la venta creada
    const [viendoFactura, setViendoFactura] = useState(false);

    const cargarCaja = useCallback(async () => {
        const res = await apiFetch(`${API_URL}/caja/actual`);
        if (res.ok) setCajaAbierta((await res.json()).abierta);
    }, []);

    const cargarProductos = useCallback(async () => {
        setLoadingProductos(true);
        try {
            const [res, resRes] = await Promise.all([apiFetch(`${API_URL}/stock`), apiFetch(`${API_URL}/ventas/reservas`)]);
            const reservado = resRes.ok ? await resRes.json() : {};   // { itemId: unidades reservadas por señas }
            if (res.ok) {
                const data = await res.json();
                // "disponible" = stock menos lo reservado por señas pendientes
                setProductos(data.filter(p => p.esActivo !== false)
                    .map(p => ({ ...p, reservado: reservado[p.id] || 0, disponible: Math.max(0, (p.stock ?? 0) - (reservado[p.id] || 0)) }))
                    .sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '')));
            }
        } finally {
            setLoadingProductos(false);
        }
    }, []);

    useEffect(() => {
        cargarCaja();
        cargarProductos();
        apiFetch(`${API_URL}/configuracion/publica`).then(async r => {
            if (r.ok) setConfig(await r.json());
        });
    }, [cargarCaja, cargarProductos]);

    // ---------- Cálculos ----------
    const precioUnitario = useCallback(
        (item) => convertir(item.precio, item.moneda || 'ARS', moneda, cot),
        [moneda, cot]
    );

    const calculadas = useMemo(() => lineas.map(l => {
        const unitario = precioUnitario(l.item);
        const bruto = round2(unitario * l.cantidad);
        const descuento = Math.min(Number(l.descuento || 0), bruto);
        return { ...l, unitario, bruto, descuento, final: round2(bruto - descuento) };
    }), [lineas, precioUnitario]);

    const subtotal = round2(calculadas.reduce((s, l) => s + l.bruto, 0));
    const descLineas = round2(calculadas.reduce((s, l) => s + l.descuento, 0));
    const descGeneral = Number(descuentoGeneral || 0);
    const total = round2(subtotal - descLineas - descGeneral);
    const descuentoTotal = round2(descLineas + descGeneral);
    const porcentajeDesc = subtotal > 0 ? (descuentoTotal / subtotal * 100) : 0;
    const cobro = resolverPagos(pagos, Math.max(0, total), config?.recargoDebito || 0, esSena);

    // ---------- Acciones del carrito ----------
    const agregar = (item) => {
        if (!item) return;
        setLineas(prev => {
            const existente = prev.find(l => l.item.id === item.id);
            if (existente) {
                if (existente.cantidad >= (item.disponible ?? item.stock ?? 0)) return prev;
                return prev.map(l => l.item.id === item.id ? { ...l, cantidad: l.cantidad + 1 } : l);
            }
            if ((item.disponible ?? item.stock ?? 0) <= 0) return prev;
            return [...prev, { item, cantidad: 1, descuento: 0, motivo: '' }];
        });
    };

    const actualizar = (id, cambios) => setLineas(prev => prev.map(l => l.item.id === id ? { ...l, ...cambios } : l));
    const quitar = (id) => setLineas(prev => prev.filter(l => l.item.id !== id));

    const cambiarPrecioFinal = (l, valor) => {
        if (valor === '') return actualizar(l.item.id, { descuento: 0 });
        const final = Number(valor);
        actualizar(l.item.id, { descuento: Math.max(0, round2(l.bruto - final)) });
    };

    const cambiarMoneda = (nueva) => {
        if (nueva === moneda || !cot) return;
        // Se convierten los descuentos ya cargados para que el precio final no cambie de valor real
        setLineas(prev => prev.map(l => ({ ...l, descuento: convertir(l.descuento, moneda, nueva, cot) })));
        if (descuentoGeneral) setDescuentoGeneral(String(convertir(descuentoGeneral, moneda, nueva, cot)));
        setPagos([PAGO_VACIO]);   // los montos cargados estaban en la otra moneda
        setMoneda(nueva);
    };

    const limpiar = () => {
        setLineas([]);
        setDescuentoGeneral('');
        setDescuentoMotivo('');
        setObservaciones('');
        setPagos([PAGO_VACIO]);
        setEsSena(false);
        setClienteSena('');
        setError('');
    };

    const nuevaVenta = () => {
        setVentaCreada(null);
        setFactura(null);
        setFacturando(false);
        setViendoFactura(false);
        setValeRestante(null);
    };

    /** Devuelve en dinero lo que le quedó al cliente en el vale (cambio por algo más barato). */
    const reintegrarVale = async (medio) => {
        setReintegrando(medio); setError('');
        const res = await apiFetch(`${API_URL}/vales/${valeRestante.codigo}/reintegrar`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ medio })
        });
        setReintegrando('');
        if (res.ok) setValeRestante({ ...valeRestante, saldo: 0, reintegrado: medio });
        else setError(await leerError(res, 'No se pudo devolver el saldo'));
    };

    // ---------- Validación y envío ----------
    const confirmar = async () => {
        setError('');
        if (lineas.length === 0) return setError('Agregue al menos un producto.');
        if (!cot) return setError('No hay cotización del dólar disponible.');
        if (total < 0) return setError('El descuento supera el total.');
        // Cada descuento necesita un motivo: el de la línea o, en su defecto, el motivo general
        const lineasSinMotivo = calculadas.some(l => l.descuento > 0 && !l.motivo.trim());
        if ((descGeneral > 0 || lineasSinMotivo) && !descuentoMotivo.trim()) {
            return setError('Indique el motivo del descuento (queda registrado quién lo aplicó y por qué).');
        }
        if (cobro.excedido) return setError('Los pagos superan el total de la venta.');
        if (cobro.valeSinCodigo) return setError('Ingresá y buscá el código del vale.');
        if (cobro.valeExcedido) return setError('El monto pagado con vale supera su saldo.');
        if (!esSena && cobro.falta > 0)
            return setError(`Los pagos no cubren el total: faltan ${formatMoney(cobro.falta, moneda)}. Si el cliente deja una seña, marcá "Es una seña".`);
        if (esSena && cobro.cubierto <= 0) return setError('Indicá cuánto deja el cliente de seña.');
        if (esSena && cobro.falta <= 0) return setError('Los pagos cubren todo el total: desmarcá "Es una seña".');
        if (esSena && !clienteSena.trim()) return setError('Para una seña indicá el nombre del cliente (y su teléfono) para identificar la reserva.');
        if (cobro.payload.some(p => p.medio === 'Credito' && !(p.recargoPorcentaje >= 0)))
            return setError('Indicá el recargo de la tarjeta de crédito (0 si no lleva).');

        setSaving(true);
        try {
            const payload = {
                items: calculadas.map(l => ({
                    itemId: l.item.id,
                    cantidad: l.cantidad,
                    descuento: l.descuento,
                    descuentoMotivo: l.motivo || null
                })),
                moneda,
                pagos: cobro.payload,
                esSena,
                clienteNombre: esSena ? clienteSena.trim() : null,
                descuentoGeneral: descGeneral,
                descuentoMotivo: descuentoMotivo || null,
                observaciones: observaciones || null
            };
            const res = await apiFetch(`${API_URL}/ventas`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            if (res.ok) {
                const venta = await res.json();
                // Si se pagó con vale y le quedó saldo, se ofrece devolverlo o dejarlo a favor
                const codigoVale = cobro.payload.find(p => p.medio === 'Vale')?.valeCodigo;
                if (codigoVale) {
                    const rv = await apiFetch(`${API_URL}/vales/${codigoVale}`);
                    if (rv.ok) {
                        const vale = await rv.json();
                        if (vale.saldo > 0) setValeRestante({ codigo: vale.codigo, saldo: vale.saldo, moneda: vale.moneda });
                    }
                }
                setVentaCreada(venta);
                limpiar();
                cargarProductos();
                if (cambio) navigate(location.pathname, { replace: true, state: null });
            } else {
                setError(await leerError(res, 'No se pudo registrar la venta'));
            }
        } catch {
            setError('Error de red al conectar con el servidor.');
        } finally {
            setSaving(false);
        }
    };

    const opciones = productos.map(p => ({
        value: p.id,
        item: p,
        isDisabled: p.disponible <= 0,
        label: `${p.sku ? `[${p.sku}] ` : ''}${p.nombre} — ${formatMoney(p.precio, p.moneda)} (Stock: ${p.disponible}${p.reservado ? `, ${p.reservado} reservado` : ''})`
    }));

    // ---------- Render ----------
    if (ventaCreada) {
        const v = ventaCreada;
        return (
            <div className="max-w-xl mx-auto space-y-6">
                <Card>
                    <CardContent className="pt-8 text-center space-y-4">
                        <CheckCircle2 className="mx-auto text-emerald-400" size={48} />
                        <h2 className="text-2xl font-display font-bold text-jewelry-light">
                            {v.estado === 'Reservada' ? `Seña #${v.id} registrada` : `Venta #${v.id} registrada`}
                        </h2>
                        <p className="text-3xl font-semibold text-jewelry-gold">{formatMoney(v.total, v.moneda)}</p>
                        {v.descuento > 0 && (
                            <p className="text-sm text-jewelry-light/60">Incluye descuento de {formatMoney(v.descuento, v.moneda)}</p>
                        )}
                        {v.recargo > 0 && (
                            <p className="text-sm text-amber-400">Incluye recargo de tarjeta de {formatMoney(v.recargo, v.moneda)}</p>
                        )}
                        {v.pagos?.length > 1 && (
                            <div className="text-sm text-jewelry-light/70 space-y-0.5">
                                {v.pagos.map(p => <p key={p.id}>{labelMedioPago(p.medio)}: {formatMoney(p.monto + p.recargo, v.moneda)}</p>)}
                            </div>
                        )}
                        {valeRestante && (
                            <div className="rounded-lg bg-sky-500/10 border border-sky-500/20 p-3 text-sm text-sky-300 space-y-2">
                                {valeRestante.saldo > 0 ? (
                                    <>
                                        <p>Al cliente le quedan <strong>{formatMoney(valeRestante.saldo, valeRestante.moneda)}</strong> a favor en el vale <strong>{valeRestante.codigo}</strong>.</p>
                                        <div className="flex flex-wrap justify-center gap-2">
                                            <Button size="sm" variant="secondary" isLoading={reintegrando === 'Efectivo'} onClick={() => reintegrarVale('Efectivo')}>Devolver en efectivo</Button>
                                            <Button size="sm" variant="secondary" isLoading={reintegrando === 'Transferencia'} onClick={() => reintegrarVale('Transferencia')}>Devolver por transferencia</Button>
                                            <Button size="sm" variant="ghost" onClick={() => setValeRestante(null)}>Dejar a favor</Button>
                                        </div>
                                    </>
                                ) : (
                                    <p>Se devolvieron {valeRestante.reintegrado === 'Efectivo' ? 'en efectivo' : 'por transferencia'} los fondos del vale {valeRestante.codigo}.</p>
                                )}
                                {error && <p className="text-red-400">{error}</p>}
                            </div>
                        )}
                        {v.estado === 'Reservada' ? (
                            <div className="rounded-lg bg-amber-500/10 border border-amber-500/20 p-3 text-sm text-amber-300">
                                Saldo pendiente: <strong>{formatMoney(v.saldo, v.moneda)}</strong>. El producto queda reservado para {v.clienteNombre}.
                                El saldo se cobra desde Ventas → "Señas pendientes"; al completarlo se descuenta el stock y se puede facturar.
                            </div>
                        ) : factura ? (
                            <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 p-3 text-sm text-emerald-400">
                                {factura.tipoNombre} {factura.numeroFormateado} emitida · CAE {factura.cae}{factura.esPrueba && ' (prueba)'}
                            </div>
                        ) : (
                            <p className="text-sm text-jewelry-light/60">¿El cliente necesita factura? Emitila ahora o más tarde desde Ventas.</p>
                        )}
                        <div className="flex flex-wrap justify-center gap-3 pt-4">
                            {v.estado === 'Reservada' ? (
                                <Button variant="outline" onClick={() => imprimirComprobante(v, config || {}, 'venta')} className="gap-2">
                                    <Printer size={16} /> Comprobante de seña
                                </Button>
                            ) : factura ? (
                                <Button onClick={() => setViendoFactura(true)} className="gap-2">
                                    <FileText size={16} /> Ver factura
                                </Button>
                            ) : (
                                <Button onClick={() => setFacturando(true)} className="gap-2">
                                    <FileText size={16} /> Facturar esta venta
                                </Button>
                            )}
                            {!factura && v.estado !== 'Reservada' && (
                                <>
                                    <Button variant="outline" onClick={() => imprimirComprobante(v, config || {}, 'presupuesto')} className="gap-2">
                                        <Printer size={16} /> Presupuesto
                                    </Button>
                                    <Button variant="outline" onClick={() => imprimirComprobante(v, config || {}, 'venta')} className="gap-2">
                                        <Printer size={16} /> Comprobante de venta
                                    </Button>
                                </>
                            )}
                            <Button variant="secondary" onClick={nuevaVenta} className="gap-2">
                                <ShoppingBag size={16} /> Nueva venta
                            </Button>
                        </div>
                    </CardContent>
                </Card>

                {facturando && (
                    <FacturarModal venta={v} onClose={() => setFacturando(false)}
                        onFacturada={(c) => { setFactura(c); setFacturando(false); setViendoFactura(true); }} />
                )}
                {viendoFactura && factura && (
                    <ComprobanteModal comprobante={factura} onClose={() => setViendoFactura(false)} />
                )}
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="flex items-end justify-between flex-wrap gap-4">
                <div>
                    <h2 className="text-3xl font-display font-bold text-jewelry-light tracking-tight">Nueva Venta</h2>
                    <p className="text-jewelry-light/60 mt-1">
                        {cot ? <>Cotización del dólar: <span className="text-jewelry-gold">{formatMoney(cot)}</span></> : (errorCotizacion || 'Cargando cotización…')}
                    </p>
                </div>
                <Button variant="ghost" onClick={() => navigate('/ventas')}>Ver ventas</Button>
            </div>

            {cajaAbierta === false && <AbrirCajaPanel onAbierta={cargarCaja} />}

            {cambio && (
                <div className="rounded-lg bg-sky-500/10 border border-sky-500/20 p-3 text-sm text-sky-300">
                    <strong>Cambio de la venta #{cambio.ventaOrigenId}:</strong> el cliente tiene {formatMoney(cambio.vale.saldo, moneda)} a favor
                    (vale {cambio.vale.codigo}), ya cargado como pago. Agregá el producto nuevo: si sale más, cobrá la diferencia;
                    si sale menos, al terminar elegís si devolver el sobrante o dejarlo a favor.
                </div>
            )}

            <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-6 items-start">
                {/* ---------- Carrito ---------- */}
                <Card>
                    <CardHeader className="border-b border-jewelry-gray pb-4">
                        <CardTitle className="text-lg">Productos</CardTitle>
                        <div className="pt-2">
                            {loadingProductos ? (
                                <div className="flex items-center text-sm text-jewelry-light/50">
                                    <Loader2 className="animate-spin mr-2" size={16} /> Cargando catálogo...
                                </div>
                            ) : (
                                <Select
                                    placeholder="Buscar por nombre, SKU o escanear código y Enter…"
                                    value={null}
                                    onChange={(opt) => agregar(opt?.item)}
                                    options={opciones}
                                    isSearchable
                                    styles={selectStyles}
                                    noOptionsMessage={() => 'No se encontraron productos'}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' && e.target.value) {
                                            const match = productos.find(i => i.sku && i.sku.toLowerCase() === e.target.value.toLowerCase());
                                            if (match) { e.preventDefault(); agregar(match); }
                                        }
                                    }}
                                />
                            )}
                        </div>
                    </CardHeader>
                    <CardContent className="pt-4">
                        {calculadas.length === 0 ? (
                            <p className="text-center text-jewelry-light/40 py-12">Todavía no hay productos en la venta.</p>
                        ) : (
                            <div className="space-y-3">
                                {calculadas.map(l => (
                                    <div key={l.item.id} className="rounded-lg border border-jewelry-gray p-4 space-y-3">
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="min-w-0">
                                                <p className="font-medium text-jewelry-light truncate">{l.item.nombre}</p>
                                                <p className="text-xs text-jewelry-light/50">
                                                    {l.item.sku && <>{l.item.sku} · </>}
                                                    Lista: {formatMoney(l.item.precio, l.item.moneda)}
                                                    {(l.item.moneda || 'ARS') !== moneda && <> → {formatMoney(l.unitario, moneda)}</>}
                                                    {' '}· Stock {l.item.disponible ?? l.item.stock}{l.item.reservado > 0 && ` (${l.item.reservado} reservado)`}
                                                </p>
                                            </div>
                                            <button onClick={() => quitar(l.item.id)} className="text-jewelry-light/40 hover:text-red-400 p-1" aria-label="Quitar">
                                                <Trash2 size={16} />
                                            </button>
                                        </div>
                                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 items-end">
                                            <div>
                                                <label className={labelClass}>Cantidad</label>
                                                <div className="flex items-center h-10 rounded-md border border-jewelry-gray">
                                                    <button className="px-3 h-full text-jewelry-light/60 hover:text-jewelry-gold" onClick={() => actualizar(l.item.id, { cantidad: Math.max(1, l.cantidad - 1) })}><Minus size={14} /></button>
                                                    <span className="flex-1 text-center text-sm">{l.cantidad}</span>
                                                    <button className="px-3 h-full text-jewelry-light/60 hover:text-jewelry-gold disabled:opacity-30" disabled={l.cantidad >= (l.item.disponible ?? l.item.stock ?? 0)} onClick={() => actualizar(l.item.id, { cantidad: l.cantidad + 1 })}><Plus size={14} /></button>
                                                </div>
                                            </div>
                                            <div>
                                                <label className={labelClass}>Precio lista</label>
                                                <p className="h-10 flex items-center text-sm text-jewelry-light/70">{formatMoney(l.bruto, moneda)}</p>
                                            </div>
                                            <div>
                                                <label className={labelClass}>Descuento</label>
                                                <input type="number" min="0" step="0.01" className={fieldClass}
                                                    value={l.descuento || ''}
                                                    onChange={e => actualizar(l.item.id, { descuento: Number(e.target.value || 0) })}
                                                    placeholder="0" />
                                            </div>
                                            <div>
                                                <label className={labelClass}>Precio final</label>
                                                <MontoInput className={`${fieldClass} ${l.descuento > 0 ? 'border-jewelry-gold text-jewelry-gold' : ''}`}
                                                    value={l.final}
                                                    onCommit={v => cambiarPrecioFinal(l, v)} />
                                            </div>
                                        </div>
                                        {l.descuento > 0 && (
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-xs text-jewelry-gold">
                                                    −{(l.descuento / l.bruto * 100).toFixed(1)}%
                                                </span>
                                                <input className={`${fieldClass} flex-1 min-w-[200px] h-9`}
                                                    value={l.motivo}
                                                    onChange={e => actualizar(l.item.id, { motivo: e.target.value })}
                                                    placeholder="Motivo del descuento" list="motivos-descuento" />
                                            </div>
                                        )}
                                    </div>
                                ))}
                                <datalist id="motivos-descuento">
                                    {MOTIVOS_RAPIDOS.map(m => <option key={m} value={m} />)}
                                </datalist>
                            </div>
                        )}
                    </CardContent>
                </Card>

                {/* ---------- Cobro ---------- */}
                <Card className="xl:sticky xl:top-24">
                    <CardContent className="pt-6 space-y-5">
                        <div>
                            <label className={labelClass}>Moneda de cobro</label>
                            <div className="grid grid-cols-2 gap-2">
                                {['ARS', 'USD'].map(m => (
                                    <button key={m} onClick={() => cambiarMoneda(m)}
                                        className={`h-10 rounded-md border text-sm font-medium transition-colors ${moneda === m ? 'border-jewelry-gold bg-jewelry-gold text-jewelry-darker' : 'border-jewelry-gray text-jewelry-light hover:border-jewelry-gold'}`}>
                                        {m === 'ARS' ? 'Pesos (ARS)' : 'Dólares (USD)'}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="grid grid-cols-[120px_1fr] gap-2">
                            <div>
                                <label className={labelClass}>Desc. general</label>
                                <input type="number" min="0" step="0.01" className={fieldClass} value={descuentoGeneral} onChange={e => setDescuentoGeneral(e.target.value)} placeholder="0" />
                            </div>
                            <div>
                                <label className={labelClass}>Motivo</label>
                                <input className={fieldClass} value={descuentoMotivo} onChange={e => setDescuentoMotivo(e.target.value)} placeholder="Ej. Pago contado efectivo" list="motivos-descuento" />
                            </div>
                        </div>

                        <input className={fieldClass} value={observaciones} onChange={e => setObservaciones(e.target.value)} placeholder="Observaciones (opcional)" />

                        {/* ---------- Pagos ---------- */}
                        <div className="border-t border-jewelry-gray pt-4 space-y-3">
                            <PagosEditor pagos={pagos} onChange={setPagos} aCubrir={Math.max(0, total)} moneda={moneda}
                                recargoDebito={config?.recargoDebito || 0} esSena={esSena} />
                            <label className="flex items-center gap-2 text-sm text-jewelry-light cursor-pointer">
                                <input type="checkbox" className="accent-jewelry-gold" checked={esSena}
                                    onChange={e => { setEsSena(e.target.checked); setPagos(p => p.map(x => ({ ...x }))); }} />
                                Es una seña (paga una parte; el producto queda reservado)
                            </label>
                            {esSena && (
                                <input className={fieldClass} value={clienteSena} onChange={e => setClienteSena(e.target.value)}
                                    placeholder="Cliente: nombre y teléfono (obligatorio)" />
                            )}
                        </div>

                        <div className="border-t border-jewelry-gray pt-4 space-y-1.5 text-sm">
                            <div className="flex justify-between text-jewelry-light/70"><span>Subtotal</span><span>{formatMoney(subtotal, moneda)}</span></div>
                            {descuentoTotal > 0 && (
                                <div className="flex justify-between text-jewelry-gold">
                                    <span>Descuentos ({porcentajeDesc.toFixed(1)}%)</span><span>−{formatMoney(descuentoTotal, moneda)}</span>
                                </div>
                            )}
                            <div className="flex justify-between text-jewelry-light/90 pt-1">
                                <span>Precio</span><span>{formatMoney(total, moneda)}</span>
                            </div>
                            {cobro.recargoTotal > 0 && (
                                <div className="flex justify-between text-amber-400">
                                    <span>Recargo tarjeta</span><span>+{formatMoney(cobro.recargoTotal, moneda)}</span>
                                </div>
                            )}
                            <div className="flex justify-between text-xl font-semibold text-jewelry-light pt-2">
                                <span>{esSena ? 'Cobra ahora' : 'Total a cobrar'}</span>
                                <span>{formatMoney(esSena ? cobro.totalCobrar : total + cobro.recargoTotal, moneda)}</span>
                            </div>
                            {esSena && (
                                <div className="flex justify-between text-amber-400 font-medium">
                                    <span>Saldo pendiente</span><span>{formatMoney(cobro.falta, moneda)}</span>
                                </div>
                            )}
                            {cot && (
                                <div className="flex justify-between text-xs text-jewelry-light/50">
                                    <span>Equivale a</span>
                                    <span>{formatMoney(convertir(total, moneda, moneda === 'ARS' ? 'USD' : 'ARS', cot), moneda === 'ARS' ? 'USD' : 'ARS')}</span>
                                </div>
                            )}
                        </div>

                        {error && (
                            <div className="p-3 rounded-md bg-red-500/10 border border-red-500/20 text-red-400 text-sm flex items-start gap-2">
                                <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" /><span>{error}</span>
                            </div>
                        )}

                        <Button className="w-full h-12 text-base" onClick={confirmar} isLoading={saving}
                            disabled={saving || lineas.length === 0 || cajaAbierta === false || !cot}>
                            {esSena ? 'Registrar seña' : 'Confirmar venta'}
                        </Button>
                        {lineas.length > 0 && (
                            <button onClick={limpiar} className="w-full text-xs text-jewelry-light/40 hover:text-red-400">Vaciar venta</button>
                        )}
                        {!esGestion && <p className="text-[11px] text-jewelry-light/40 text-center">Los descuentos quedan registrados con su usuario.</p>}
                    </CardContent>
                </Card>
            </div>
        </div>
    );
};

export default PuntoVenta;

import React, { useState } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
import { fieldClass, labelClass } from './selectStyles';
import { formatMoney, leerError, MEDIOS_PAGO } from '../utils/format';
import { PAGO_VACIO, resolverPagos } from '../utils/pagos';
import { apiFetch, API_URL } from '../utils/api';

/** Código del vale a favor: se consulta el saldo antes de usarlo. */
const ValeFila = ({ pago, onChange, moneda }) => {
    const [codigo, setCodigo] = useState(pago.valeCodigo || '');
    const [buscando, setBuscando] = useState(false);
    const [error, setError] = useState('');

    const buscar = async () => {
        if (!codigo.trim()) return;
        setBuscando(true); setError('');
        const res = await apiFetch(`${API_URL}/vales/${encodeURIComponent(codigo.trim().toUpperCase())}`);
        setBuscando(false);
        if (!res.ok) { setError(await leerError(res, 'Vale no encontrado')); onChange({ valeCodigo: '', valeSaldo: null }); return; }
        const v = await res.json();
        if (v.moneda !== moneda) setError(`El vale está en ${v.moneda}: se convierte con la cotización del día.`);
        onChange({ valeCodigo: v.codigo, valeSaldo: v.moneda === moneda ? v.saldo : null, valeCliente: v.clienteNombre });
    };

    return (
        <div className="space-y-1">
            <div className="grid grid-cols-[1fr_auto] gap-2">
                <input className={fieldClass} value={codigo} onChange={e => setCodigo(e.target.value.toUpperCase())}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); buscar(); } }}
                    placeholder="Código del vale (ej. V123456)" aria-label="Código del vale" />
                <button onClick={buscar} disabled={buscando} className="px-3 rounded-md border border-jewelry-gray text-jewelry-light/70 hover:text-jewelry-gold hover:border-jewelry-gold" aria-label="Buscar vale">
                    <Search size={15} />
                </button>
            </div>
            {pago.valeCodigo && pago.valeSaldo != null && (
                <p className="text-xs text-emerald-400">
                    Vale {pago.valeCodigo}{pago.valeCliente && ` · ${pago.valeCliente}`}: saldo {formatMoney(pago.valeSaldo, moneda)}
                </p>
            )}
            {error && <p className="text-xs text-amber-400">{error}</p>}
        </div>
    );
};


/** Lista de pagos editable: medio, monto y, para tarjetas, recargo (y cuotas en crédito). */
const PagosEditor = ({ pagos, onChange, aCubrir, moneda, recargoDebito = 0, esSena = false }) => {
    const r = resolverPagos(pagos, aCubrir, recargoDebito, esSena);
    const actualizar = (i, cambios) => onChange(pagos.map((p, j) => (j === i ? { ...p, ...cambios } : p)));
    const quitar = (i) => onChange(pagos.filter((_, j) => j !== i));
    const agregar = () => {
        // Si el último pago estaba "automático", se le fija el monto que tenía para que el nuevo tome el resto
        const fijados = pagos.map((p, i) => (i === pagos.length - 1 && p.monto === '' && !esSena && r.filas[i]?.monto > 0
            ? { ...p, monto: String(r.filas[i].monto) } : p));
        onChange([...fijados, { ...PAGO_VACIO, medio: 'Transferencia' }]);
    };

    return (
        <div className="space-y-2">
            <label className={labelClass}>Pagos {pagos.length > 1 && <span className="normal-case text-jewelry-gold">(combinado)</span>}</label>
            {r.filas.map((f, i) => (
                <div key={i} className="rounded-md border border-jewelry-gray p-2 space-y-2">
                    <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
                        <select className={fieldClass} value={f.medio} onChange={e => actualizar(i, { medio: e.target.value })} aria-label="Medio de pago">
                            {MEDIOS_PAGO.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                        </select>
                        <input type="number" min="0" step="0.01" className={fieldClass} value={pagos[i].monto}
                            onChange={e => actualizar(i, { monto: e.target.value })}
                            placeholder={f.automatico ? `${f.monto.toLocaleString('es-AR')} (resto)` : 'Monto'} aria-label="Monto" />
                        {pagos.length > 1 ? (
                            <button onClick={() => quitar(i)} className="px-2 text-jewelry-light/40 hover:text-red-400" aria-label="Quitar pago"><Trash2 size={15} /></button>
                        ) : <span className="w-0" />}
                    </div>
                    {f.medio === 'Vale' && (
                        <ValeFila pago={pagos[i]} moneda={moneda} onChange={cambios => actualizar(i, cambios)} />
                    )}
                    {f.medio === 'Vale' && f.valeSaldo != null && f.monto > f.valeSaldo + 0.001 && (
                        <p className="text-xs text-red-400">El monto supera el saldo del vale.</p>
                    )}
                    {f.medio === 'Credito' && (
                        <div className="grid grid-cols-2 gap-2">
                            <div className="relative">
                                <input type="number" min="0" max="200" step="0.5" className={`${fieldClass} pr-7`} value={pagos[i].recargo}
                                    onChange={e => actualizar(i, { recargo: e.target.value })} placeholder="Recargo" aria-label="Recargo %" />
                                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-jewelry-light/50">%</span>
                            </div>
                            <select className={fieldClass} value={pagos[i].cuotas} onChange={e => actualizar(i, { cuotas: Number(e.target.value) })} aria-label="Cuotas">
                                {[1, 2, 3, 5, 6, 8, 9, 12, 18, 24].map(c => <option key={c} value={c}>{c === 1 ? '1 pago' : `${c} cuotas`}</option>)}
                            </select>
                        </div>
                    )}
                    {f.recargo > 0 && (
                        <p className="text-xs text-amber-400">
                            Recargo {f.pct}%: +{formatMoney(f.recargo, moneda)} → cobra {formatMoney(f.monto + f.recargo, moneda)}
                            {f.medio === 'Credito' && f.cuotas > 1 && <> ({f.cuotas} cuotas de {formatMoney((f.monto + f.recargo) / f.cuotas, moneda)})</>}
                        </p>
                    )}
                    {f.medio === 'Debito' && !(f.pct > 0) && <p className="text-xs text-jewelry-light/40">Débito sin recargo.</p>}
                </div>
            ))}
            <button onClick={agregar} className="w-full h-9 rounded-md border border-dashed border-jewelry-gray text-sm text-jewelry-light/60 hover:text-jewelry-gold hover:border-jewelry-gold flex items-center justify-center gap-1.5">
                <Plus size={14} /> Agregar otro medio de pago
            </button>
            {r.excedido && <p className="text-xs text-red-400">Los pagos superan el total ({formatMoney(aCubrir, moneda)}).</p>}
        </div>
    );
};

export default PagosEditor;

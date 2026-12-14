import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Printer, X } from 'lucide-react';
import Button from './Button';
import { apiFetch, API_URL } from '../utils/api';
import { formatFechaHora, formatMoney, leerError } from '../utils/format';
import { imprimirVale } from '../utils/comprobante';

/** Vales a favor con saldo: reimprimir o devolver el saldo en dinero. */
const ValesModal = ({ config, onClose }) => {
    const [vales, setVales] = useState(null);
    const [accion, setAccion] = useState('');
    const [error, setError] = useState('');

    const cargar = useCallback(async () => {
        const res = await apiFetch(`${API_URL}/vales?conSaldo=true`);
        setVales(res.ok ? await res.json() : []);
    }, []);

    useEffect(() => { cargar(); }, [cargar]);

    const reintegrar = async (vale, medio) => {
        if (!window.confirm(`¿Devolver ${formatMoney(vale.saldo, vale.moneda)} del vale ${vale.codigo} ${medio === 'Efectivo' ? 'en efectivo' : 'por transferencia'}?`)) return;
        setAccion(vale.codigo + medio); setError('');
        const res = await apiFetch(`${API_URL}/vales/${vale.codigo}/reintegrar`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ medio })
        });
        setAccion('');
        if (res.ok) cargar();
        else setError(await leerError(res));
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
            <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-jewelry-gray bg-jewelry-darker" onClick={e => e.stopPropagation()}>
                <div className="flex items-start justify-between p-5 border-b border-jewelry-gray">
                    <div>
                        <h3 className="text-lg font-display font-semibold text-jewelry-light">Vales a favor</h3>
                        <p className="text-sm text-jewelry-light/60">Saldos de clientes por devoluciones. Se usan como medio de pago "Vale a favor".</p>
                    </div>
                    <button onClick={onClose} className="text-jewelry-light/50 hover:text-jewelry-light"><X size={20} /></button>
                </div>
                <div className="p-5">
                    {error && <p className="text-sm text-red-400 mb-3">{error}</p>}
                    {vales === null ? (
                        <div className="flex justify-center py-10 text-jewelry-light/50"><Loader2 className="animate-spin" /></div>
                    ) : vales.length === 0 ? (
                        <p className="text-center text-jewelry-light/40 py-10">No hay vales con saldo.</p>
                    ) : (
                        <div className="divide-y divide-jewelry-gray/50 text-sm">
                            {vales.map(v => (
                                <div key={v.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                        <p className="text-jewelry-light"><span className="font-semibold text-jewelry-gold">{v.codigo}</span> · {v.clienteNombre || 'Sin nombre'}</p>
                                        <p className="text-xs text-jewelry-light/50">{formatFechaHora(v.fecha)} · {v.observaciones}</p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <span className="font-semibold text-jewelry-light mr-2">{formatMoney(v.saldo, v.moneda)}</span>
                                        <Button size="sm" variant="ghost" onClick={() => imprimirVale(v, {}, config)} aria-label="Imprimir vale"><Printer size={14} /></Button>
                                        <Button size="sm" variant="secondary" isLoading={accion === v.codigo + 'Efectivo'} onClick={() => reintegrar(v, 'Efectivo')}>Devolver efectivo</Button>
                                        <Button size="sm" variant="secondary" isLoading={accion === v.codigo + 'Transferencia'} onClick={() => reintegrar(v, 'Transferencia')}>Transferencia</Button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default ValesModal;

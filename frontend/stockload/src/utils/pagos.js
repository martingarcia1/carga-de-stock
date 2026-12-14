import { round2 } from './format';

export const PAGO_VACIO = { medio: 'Efectivo', monto: '', recargo: '', cuotas: 1 };

/** Pago con un vale a favor ya consultado (código y saldo disponible). */
export const pagoConVale = (vale) => ({ ...PAGO_VACIO, medio: 'Vale', valeCodigo: vale.codigo, valeSaldo: vale.saldo, valeCliente: vale.clienteNombre, monto: '' });

/**
 * Calcula los pagos tal como los va a registrar el backend.
 *  - Cada pago cancela "monto" del precio; las tarjetas suman un recargo encima.
 *  - Crédito: % que escribe el vendedor. Débito: % de Configuración.
 *  - Si el último pago no tiene monto y no es seña, cubre lo que falta (caso típico: un solo pago).
 *  - Un vale sin monto usa todo lo que pueda de su saldo (hasta cubrir el total).
 */
export const resolverPagos = (pagos, aCubrir, recargoDebito = 0, esSena = false) => {
    let restante = round2(aCubrir);
    const filas = pagos.map((p, i) => {
        const ultimo = i === pagos.length - 1;
        const vacio = p.monto === '' || p.monto == null;
        let monto;
        if (!vacio) monto = round2(Number(p.monto));
        else if (p.medio === 'Vale' && p.valeSaldo > 0) monto = Math.max(0, Math.min(round2(p.valeSaldo), restante));
        else monto = ultimo && !esSena ? Math.max(0, restante) : 0;
        restante = round2(restante - monto);
        const pct = p.medio === 'Credito' ? Number(p.recargo || 0) : p.medio === 'Debito' ? Number(recargoDebito || 0) : 0;
        const recargo = round2(monto * pct / 100);
        return { ...p, monto, pct, recargo, automatico: vacio && monto > 0 };
    });
    const cubierto = round2(filas.reduce((s, f) => s + f.monto, 0));
    const recargoTotal = round2(filas.reduce((s, f) => s + f.recargo, 0));
    return {
        filas,
        cubierto,
        falta: round2(Math.max(0, aCubrir - cubierto)),
        excedido: cubierto > round2(aCubrir) + 0.001,
        valeExcedido: filas.some(f => f.medio === 'Vale' && f.valeSaldo != null && f.monto > f.valeSaldo + 0.001),
        valeSinCodigo: filas.some(f => f.medio === 'Vale' && f.monto > 0 && !f.valeCodigo),
        recargoTotal,
        totalCobrar: round2(cubierto + recargoTotal),
        // Lo que se manda a la API
        payload: filas.filter(f => f.monto > 0).map(f => ({
            medio: f.medio, monto: f.monto, recargoPorcentaje: f.medio === 'Credito' ? f.pct : 0,
            cuotas: f.medio === 'Credito' ? Number(f.cuotas || 1) : null,
            valeCodigo: f.medio === 'Vale' ? f.valeCodigo : null,
        })),
    };
};

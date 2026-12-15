/*
 * EFECTIVO CON UN DECIMAL. En efectivo no circulan monedas de 1 ni de 5 céntimos: lo que se cobra y lo que entrega el
 * cliente van en múltiplos de S/ 0.10. Si lo que se aplica a la deuda tiene céntimos (S/ 12.44), se cobra hacia arriba
 * (S/ 12.50): la empresa nunca regala un céntimo y la diferencia (S/ 0.06) queda como redondeo a su favor. El servidor
 * aplica la misma regla (CobroServicio); esto solo la anticipa en pantalla.
 */

const centimos = (x: number) => Math.round((Number.isFinite(x) ? x : 0) * 100);

/** ¿Es un múltiplo de S/ 0.10? (S/ 12.50 sí, S/ 12.44 no). */
export const esDecimo = (x: number) => centimos(x) % 10 === 0;

/** Redondea hacia arriba a S/ 0.10: 12.44 → 12.50; 12.50 → 12.50. */
export const techoDecimo = (x: number) => Math.ceil(centimos(x) / 10) / 10;

/** Lo que se cobra en efectivo para aplicar `aplicado` a la deuda, y el redondeo a favor de la empresa. */
export function cobroEnEfectivo(aplicado: number) {
  const cobrado = techoDecimo(aplicado);
  return { cobrado, redondeo: (centimos(cobrado) - centimos(aplicado)) / 100 };
}

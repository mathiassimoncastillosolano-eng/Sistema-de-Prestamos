import { describe, expect, it } from 'vitest';
import { esRolValido, moduloDeRuta, puedeAccederARuta, puedeAccederAModulo, rutaInicio, type Modulo } from '@/lib/permissions';
import { gruposPara } from '@/components/layout/nav';

const MODULOS: Modulo[] = ['dashboard', 'clientes', 'solicitud', 'prestamos', 'cobranza'];

describe('permisos por rol', () => {
  it('asesor accede a clientes, solicitud, préstamos y cobranza, pero no al dashboard', () => {
    (['clientes', 'solicitud', 'prestamos', 'cobranza'] as Modulo[]).forEach((m) => expect(puedeAccederAModulo('asesor', m)).toBe(true));
    expect(puedeAccederAModulo('asesor', 'dashboard')).toBe(false);
  });
  it('cada rol entra por su pantalla de inicio', () => {
    expect(rutaInicio('gerencia')).toBe('/');
    expect(rutaInicio('asesor')).toBe('/prestamos');
  });
  it('gerencia consulta dashboard y préstamos (solo lectura); no registra clientes, solicitudes ni cobros', () => {
    (['dashboard', 'prestamos'] as Modulo[]).forEach((m) => expect(puedeAccederAModulo('gerencia', m)).toBe(true));
    (['clientes', 'solicitud', 'cobranza'] as Modulo[]).forEach((m) => expect(puedeAccederAModulo('gerencia', m)).toBe(false));
  });
  it('un rol desconocido, vacío o con otra capitalización no recibe ningún permiso', () => {
    for (const rol of ['auditor', '', 'ASESOR', 'Gerencia', ' asesor', null, undefined, 7]) {
      expect(esRolValido(rol)).toBe(false);
      MODULOS.forEach((m) => expect(puedeAccederAModulo(rol, m)).toBe(false));
    }
  });
  it('autoriza por URL, incluidas las rutas de detalle', () => {
    expect(moduloDeRuta('/')).toBe('dashboard');
    expect(moduloDeRuta('/clientes/C001')).toBe('clientes');
    expect(moduloDeRuta('/prestamos/PR-1001')).toBe('prestamos');
    expect(moduloDeRuta('/solicitud/C001')).toBe('solicitud');
    expect(moduloDeRuta('/nada')).toBeNull();
    expect(moduloDeRuta('/cuotas')).toBe('prestamos'); // enlace antiguo: se autoriza (y redirige) como Préstamos
    for (const ruta of ['/clientes', '/clientes/C001', '/solicitud', '/solicitud/C001']) {
      expect(puedeAccederARuta('gerencia', ruta)).toBe(false);
      expect(puedeAccederARuta('asesor', ruta)).toBe(true);
    }
    for (const ruta of ['/prestamos', '/prestamos/PR-1001', '/prestamos/x/cobro', '/cuotas']) {
      expect(puedeAccederARuta('gerencia', ruta)).toBe(true);
      expect(puedeAccederARuta('asesor', ruta)).toBe(true);
    }
    // Las rutas de caja y reposiciones ya no existen: no pertenecen a ningún módulo (caen en el 404).
    for (const ruta of ['/caja', '/caja/abc', '/reposiciones', '/supervision']) expect(moduloDeRuta(ruta)).toBeNull();
    expect(puedeAccederARuta('gerencia', '/')).toBe(true);
    expect(puedeAccederARuta('asesor', '/')).toBe(false);
    expect(puedeAccederARuta('auditor', '/')).toBe(false);
  });
});

describe('menú lateral', () => {
  const etiquetas = (rol: string) => gruposPara((m) => puedeAccederAModulo(rol, m)).flatMap((g) => g.items.map((i) => i.label));
  it('asesor: Préstamos, Pago con voucher y Clientes, sin Dashboard ni caja', () => {
    expect(etiquetas('asesor')).toEqual(['Préstamos', 'Pago con voucher', 'Clientes', 'Nueva solicitud']);
  });
  it('gerencia: Dashboard y Préstamos (consulta), sin grupos vacíos ni caja', () => {
    expect(etiquetas('gerencia')).toEqual(['Dashboard', 'Préstamos']);
    expect(etiquetas('gerencia').join(' ')).not.toMatch(/caja|reposici/i);
  });
  it('rol desconocido: menú vacío', () => {
    expect(gruposPara((m) => puedeAccederAModulo('auditor', m))).toEqual([]);
  });
});

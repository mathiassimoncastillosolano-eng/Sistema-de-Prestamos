package com.nexora.backend.pagos.yape;

import com.nexora.backend.pagos.yape.YapeTipos.Candidato;
import com.nexora.backend.pagos.yape.YapeTipos.Consulta;
import com.nexora.backend.pagos.yape.YapeTipos.Falla;
import com.nexora.backend.pagos.yape.YapeTipos.Modo;
import com.nexora.backend.pagos.yape.YapeTipos.ProveedorYape;
import com.nexora.backend.pagos.yape.YapeTipos.Resultado;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * Adaptador SIMULADO: no realiza ninguna llamada externa. Consulta fixtures deterministas y persistentes (tabla
 * yape_simulacion_fixtures). NO acepta cualquier código: solo hay coincidencia si existe un fixture con ese monto y código
 * exactos dentro de la ventana de minutos. Cada fixture tiene su propia identidad (nunca id=0 universal).
 */
public final class ProveedorYapeSimulado implements ProveedorYape {

    /** Una fila de fixtures. {@code errorSimulado} no nulo ⇒ consultar ese caso produce ese error. */
    public record Fixture(String receptorCodigo, String pagoExternoId, String hashUnico, BigDecimal monto, String codigoSeg,
                          String remitente, int minutosAtras, String errorSimulado, Integer esperaSegundos) { }

    /** Origen de los fixtures (JDBC en producción, memoria en pruebas). */
    public interface Fixtures {
        List<Fixture> buscar(BigDecimal monto, String codigo);
    }

    /** Local simulado al que pertenecen los fixtures «correctos»: todos los receptores simulados comparten esta identidad. */
    public static final String NEGOCIO_SIMULADO = "SIM-RECEPTOR";

    private final Fixtures fixtures;
    private final Clock reloj;

    public ProveedorYapeSimulado(Fixtures fixtures, Clock reloj) {
        this.fixtures = fixtures;
        this.reloj = reloj;
    }

    @Override
    public Modo modo() {
        return Modo.SIMULADO;
    }

    @Override
    public Resultado verificar(Consulta c) {
        List<Candidato> encontrados = new ArrayList<>();
        for (Fixture f : fixtures.buscar(c.monto(), c.codigo())) {
            if (f.errorSimulado() != null) {
                return switch (f.errorSimulado()) {
                    case "TIMEOUT" -> Resultado.error(Falla.TIMEOUT, null, "Simulación: el proveedor no respondió a tiempo.");
                    case "LIMITE" -> Resultado.error(Falla.LIMITE, f.esperaSegundos() == null ? 30 : f.esperaSegundos(),
                            "Simulación: límite de consultas alcanzado.");
                    case "AUTENTICACION" -> Resultado.error(Falla.CREDENCIAL_INVALIDA, null, "Simulación: llave inválida.");
                    case "PLAN" -> Resultado.error(Falla.PLAN_SIN_PERMISO, null, "Simulación: plan suspendido.");
                    default -> Resultado.error(Falla.RESPUESTA_INVALIDA, null, "Simulación: respuesta no JSON.");
                };
            }
            if (f.minutosAtras() > c.minutos()) {
                continue; // retraso: la notificación existe pero cae fuera de la ventana pedida
            }
            if (f.monto().compareTo(c.monto()) != 0 || !f.codigoSeg().equals(c.codigo())) {
                continue;
            }
            OffsetDateTime notif = OffsetDateTime.now(reloj).minusMinutes(f.minutosAtras()).withNano(0);
            encontrados.add(new Candidato(f.pagoExternoId(), f.hashUnico(), f.monto().setScale(2), "PEN", f.remitente(),
                    f.codigoSeg(), notif, notif.plusSeconds(2), f.receptorCodigo(), "yape"));
        }
        encontrados.sort((a, b) -> b.fechaNotif().compareTo(a.fechaNotif()));
        return Resultado.de(encontrados, false);
    }
}

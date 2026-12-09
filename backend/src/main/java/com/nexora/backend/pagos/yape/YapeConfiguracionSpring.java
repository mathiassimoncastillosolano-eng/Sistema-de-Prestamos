package com.nexora.backend.pagos.yape;

import java.time.Clock;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.EnumerablePropertySource;
import org.springframework.core.env.Environment;
import org.springframework.core.env.PropertySource;

/**
 * Construye UNA vez, al arrancar, la configuración de Yape y los adaptadores. Las llaves se leen del entorno del servidor:
 * NOTIPAGOS_API_KEY (referencia DEFAULT) y NOTIPAGOS_API_KEY_<REFERENCIA> para una credencial por receptor. Ninguna llave
 * pasa por el navegador, la base de datos ni los registros. Cambiar variables exige reiniciar o redesplegar.
 */
@Configuration
public class YapeConfiguracionSpring {

    @Bean
    public ConfiguracionYape configuracionYape(Environment env,
            @Value("${nexora.yape.modo:AUTO}") String modo,
            @Value("${nexora.yape.notipagos.base-url:https://panel.notipagos.net.pe/api/ext/v1/}") String baseUrl,
            @Value("${nexora.yape.notipagos.tipo:yape}") String tipo,
            @Value("${nexora.yape.notipagos.lookback-minutos:15}") int minutos,
            @Value("${nexora.yape.notipagos.connect-timeout-ms:0}") int connectMs,
            @Value("${nexora.yape.notipagos.read-timeout-ms:0}") int readMs) {
        java.util.function.Function<String, String> llaves = ref -> {
            if (ref == null || !ref.matches("[A-Za-z0-9_]{1,40}")) {
                return null;
            }
            return ConfiguracionYape.CREDENCIAL_POR_DEFECTO.equalsIgnoreCase(ref)
                    ? env.getProperty("NOTIPAGOS_API_KEY")
                    : env.getProperty("NOTIPAGOS_API_KEY_" + ref.toUpperCase());
        };
        return new ConfiguracionYape(modo, baseUrl, tipo, minutos, connectMs, readMs, llaves, hayLlaves(env));
    }

    /** ¿Hay alguna llave NOTIPAGOS_API_KEY[_REF] no vacía? (señal de que se intentó activar el modo real). */
    private static boolean hayLlaves(Environment env) {
        if (env instanceof ConfigurableEnvironment ce) {
            for (PropertySource<?> ps : ce.getPropertySources()) {
                if (ps instanceof EnumerablePropertySource<?> eps) {
                    for (String nombre : eps.getPropertyNames()) {
                        if (nombre.startsWith("NOTIPAGOS_API_KEY")) {
                            String v = env.getProperty(nombre);
                            if (v != null && !v.isBlank()) {
                                return true;
                            }
                        }
                    }
                }
            }
        }
        String global = env.getProperty("NOTIPAGOS_API_KEY");
        return global != null && !global.isBlank();
    }

    /** Adaptadores disponibles en este proceso: el real existe solo si el modo efectivo es REAL (no hay cliente de red en simulación). */
    public record Proveedores(YapeTipos.ProveedorYape simulado, YapeTipos.ProveedorYape real) { }

    @Bean
    public Proveedores proveedoresYape(ConfiguracionYape cfg, YapeRepositorio fixtures, Clock reloj) {
        return new Proveedores(new ProveedorYapeSimulado(fixtures, reloj),
                cfg.efectivo() == ConfiguracionYape.Efectivo.REAL ? new ProveedorYapeHttp(cfg) : null);
    }
}

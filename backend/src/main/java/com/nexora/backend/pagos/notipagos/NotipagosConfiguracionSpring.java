package com.nexora.backend.pagos.notipagos;

import com.nexora.backend.pagos.notipagos.NotipagosTipos.ConsultaNotipagos;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Construye UNA vez, al arrancar, la configuración y el cliente de NotiPagos. La llave sale del entorno del servidor
 * (NOTIPAGOS_API_KEY) y nunca pasa por el navegador, la base de datos ni los registros.
 */
@Configuration
public class NotipagosConfiguracionSpring {

    @Bean
    public NotipagosConfiguracion notipagosConfiguracion(
            @Value("${nexora.notipagos.base-url:https://panel.notipagos.net.pe/api/ext/v1/}") String baseUrl,
            @Value("${nexora.notipagos.api-key:}") String llave,
            @Value("${nexora.notipagos.empresa-id:}") String empresaId,
            @Value("${nexora.notipagos.tipo:yape}") String tipo,
            @Value("${nexora.notipagos.connect-timeout-ms:5000}") int connectMs,
            @Value("${nexora.notipagos.read-timeout-ms:10000}") int readMs) {
        return new NotipagosConfiguracion(baseUrl, llave, empresaId, tipo, connectMs, readMs);
    }

    @Bean
    public ConsultaNotipagos consultaNotipagos(NotipagosConfiguracion cfg) {
        return new NotipagosCliente(cfg);
    }
}

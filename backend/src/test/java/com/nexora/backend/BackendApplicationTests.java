package com.nexora.backend;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.test.context.SpringBootTest;

/**
 * Arranca toda la aplicación, así que necesita una base de datos real. Solo se ejecuta si está definida
 * SUPABASE_DB_URL (junto con SUPABASE_DB_USER y SUPABASE_DB_PASSWORD); sin ella se omite en vez de fallar.
 */
@SpringBootTest
@EnabledIfEnvironmentVariable(named = "SUPABASE_DB_URL", matches = ".+")
class BackendApplicationTests {

	@Test
	void contextLoads() {
	}

}

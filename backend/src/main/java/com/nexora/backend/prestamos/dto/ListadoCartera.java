package com.nexora.backend.prestamos.dto;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * Cartera consultada por sucursal y período. Dice SIEMPRE qué se está viendo y cuánto queda fuera: el filtro no esconde
 * registros sin avisar ({@code totalSucursal} es todo lo que hay en el alcance; {@code mostrados} lo que cumple el alcance
 * elegido).
 */
public record ListadoCartera(
        /** Sucursal consultada; null = todas (solo gerencia). */
        UUID agenciaId,
        String agenciaNombre,
        /** yyyy-MM del período de vencimientos. Filtrar vencimientos NO es filtrar por mes de creación. */
        String periodo,
        /** CARTERA (cuotas sin pagar que vencen en el período + morosos) | TODOS (incluye pagados, futuros y extrajudiciales). */
        String alcance,
        boolean soloMios,
        /** Fecha de negocio con la que se evaluó todo (America/Lima). */
        LocalDate fechaCorte,
        LocalDate semanaDesde,
        LocalDate semanaHasta,
        int totalSucursal,
        int mostrados,
        /** El usuario puede modificar (cobrar, registrar vouchers) en la sucursal consultada. */
        boolean puedeOperar,
        List<AgenciaOpcion> agencias,
        List<PrestamoListado> prestamos) {

    public record AgenciaOpcion(UUID id, String nombre, boolean propia) { }
}

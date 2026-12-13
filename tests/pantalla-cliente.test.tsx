/* Pantalla del cliente: recibe el estado del cobro por BroadcastChannel y muestra monto, instrucción y pago recibido. */
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { crearEmisor, type EstadoPantallaCliente } from '@/features/pagos/canal-cliente';
import PantallaClientePage from '@/features/pagos/pantalla-cliente-page';

const base: EstadoPantallaCliente = {
  cliente: 'ANA TORRES', agencia: 'Agencia Trujillo', monto: 10, falta: 10, medio: 'YAPE', qrTexto: null, fase: 'ESPERANDO', comprobante: null
};

describe('Pantalla del cliente', () => {
  let estado: EstadoPantallaCliente | null = base;
  const emisor = crearEmisor(() => estado);
  afterEach(() => { estado = base; });

  it('al abrirse pide el estado y muestra el monto y cómo pagar; luego se pone en «pago recibido»', async () => {
    render(<PantallaClientePage />);
    expect(await screen.findByText('Hola, ANA TORRES')).toBeInTheDocument();
    expect(screen.getByText(/Escanee el QR con Yape, Plin/)).toBeInTheDocument();

    estado = { ...base, medio: 'TARJETA' };
    act(() => emisor.enviar());
    expect(await screen.findByText(/Acerque o inserte su tarjeta/)).toBeInTheDocument();

    estado = { ...base, falta: 0, fase: 'REGISTRADO', comprobante: 'CP-000007' };
    act(() => emisor.enviar());
    expect(await screen.findByText('¡Gracias por su pago!')).toBeInTheDocument();
    expect(screen.getByText('Comprobante CP-000007')).toBeInTheDocument();
  });
});

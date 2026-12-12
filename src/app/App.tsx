import { MotionConfig } from 'motion/react';
import { lazy, useEffect } from 'react';
import { HashRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout/app-shell';
import { Toaster, toast } from '@/components/ui/toast';
import { TooltipProvider } from '@/components/ui/tooltip';
import LoginPage from '@/features/auth/login-page';
import { PantallaCarga, PantallaErrorSesion, PantallaRolNoReconocido } from '@/features/auth/session-screens';
import NotFoundPage from '@/features/not-found';
import PantallaClientePage from '@/features/pagos/pantalla-cliente-page';
import { AuthProvider, useAuth } from '@/hooks/use-auth';
import { rutaInicio, type Modulo } from '@/lib/permissions';
import { ThemeProvider } from '@/hooks/use-theme';

/* Carga diferida por pantalla: el dashboard (gráficos) no pesa en el resto de rutas.
   Con la protección por rol, el código de un módulo prohibido ni siquiera se descarga. */
const CobroPage = lazy(() => import('@/features/pagos/cobro-page'));
const VoucherPage = lazy(() => import('@/features/pagos/voucher-page'));
const DashboardPage = lazy(() => import('@/features/dashboard/dashboard-page'));
const ClientsPage = lazy(() => import('@/features/clients/clients-page'));
const ClientDetailPage = lazy(() => import('@/features/clients/client-detail-page'));
const RequestPage = lazy(() => import('@/features/loans/request-page'));
const LoansPage = lazy(() => import('@/features/loans/loans-page'));
const LoanDetailPage = lazy(() => import('@/features/loans/loan-detail-page'));

/** Guard de ruta: decide por URL (no por el menú). Sin permiso redirige a la pantalla de inicio del rol. */
function Protegida({ modulo }: { modulo: Modulo }) {
  const { puede, usuario } = useAuth();
  const permitido = puede(modulo);
  useEffect(() => { if (!permitido) toast.info('Tu rol no tiene acceso a ese módulo.'); }, [permitido]);
  return permitido ? <Outlet /> : <Navigate to={rutaInicio(usuario?.rol)} replace />;
}

/** «/» es el dashboard de la gerencia; el asesor no tiene dashboard y entra directo a Préstamos. */
function Inicio() {
  const { puede, usuario } = useAuth();
  return puede('dashboard') ? <DashboardPage /> : <Navigate to={rutaInicio(usuario?.rol)} replace />;
}

function Rutas() {
  const { fase, usuario } = useAuth();

  if (fase === 'cargando') return <PantallaCarga />;
  if (fase === 'error') return <PantallaErrorSesion />;
  if (fase === 'anonimo' || !usuario) return <LoginPage />;
  if (!usuario.rol) return <PantallaRolNoReconocido />;

  return (
    <Routes>
      {/* Ventana que mira el cliente: sin menú ni cabecera, solo el monto y cómo pagar. */}
      <Route path="pantalla-cliente" element={<PantallaClientePage />} />
      <Route element={<AppShell />}>
        <Route index element={<Inicio />} />
        <Route element={<Protegida modulo="clientes" />}>
          <Route path="clientes" element={<ClientsPage />} />
          <Route path="clientes/:id" element={<ClientDetailPage />} />
        </Route>
        <Route element={<Protegida modulo="solicitud" />}>
          <Route path="solicitud" element={<RequestPage />} />
          <Route path="solicitud/:clienteId" element={<RequestPage />} />
        </Route>
        <Route element={<Protegida modulo="prestamos" />}>
          <Route path="prestamos" element={<LoansPage />} />
          {/* El pago con voucher se abre desde cada préstamo; la URL del antiguo módulo vuelve al listado. */}
          <Route path="prestamos/voucher" element={<Navigate to="/prestamos" replace />} />
          <Route path="prestamos/:id" element={<LoanDetailPage />} />
          <Route path="prestamos/:id/cobro" element={<CobroPage />} />
          <Route path="prestamos/:id/voucher" element={<VoucherPage />} />
          {/* Enlace antiguo (favoritos) del módulo eliminado: el cronograma vive en el detalle de cada préstamo. */}
          <Route path="cuotas" element={<Navigate to="/prestamos" replace />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        {/* reducedMotion="user": respeta prefers-reduced-motion en todas las animaciones de Motion */}
        <MotionConfig reducedMotion="user">
          <TooltipProvider>
            <HashRouter><Rutas /></HashRouter>
            <Toaster />
          </TooltipProvider>
        </MotionConfig>
      </AuthProvider>
    </ThemeProvider>
  );
}

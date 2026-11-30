import { useCallback, useEffect, useState } from 'react';
import type { AppRoute } from '@/types/meeting';

export function parseRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';

  if (clean === '/' || clean === '') {
    return { name: 'landing' };
  }
  if (clean === '/login') {
    return { name: 'login' };
  }
  if (clean === '/signup') {
    return { name: 'signup' };
  }
  if (clean === '/dashboard') {
    return { name: 'dashboard' };
  }
  if (clean === '/dashboard/meetings') {
    return { name: 'meetings' };
  }
  if (clean.startsWith('/workspace/')) {
    const meetingId = decodeURIComponent(clean.replace('/workspace/', ''));
    if (meetingId) {
      return { name: 'workspace', meetingId };
    }
  }
  if (clean === '/workspace') {
    return { name: 'workspace', meetingId: '' };
  }

  return { name: 'landing' };
}

export function routeToPath(route: AppRoute): string {
  switch (route.name) {
    case 'landing':
      return '/';
    case 'login':
      return '/login';
    case 'signup':
      return '/signup';
    case 'dashboard':
      return '/dashboard';
    case 'meetings':
      return '/dashboard/meetings';
    case 'workspace':
      return route.meetingId
        ? `/workspace/${encodeURIComponent(route.meetingId)}`
        : '/workspace';
  }
}

export function useAppRouter() {
  const [route, setRoute] = useState<AppRoute>(() =>
    parseRoute(window.location.pathname)
  );

  useEffect(() => {
    const handlePopState = () => {
      setRoute(parseRoute(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback(
    (nextRoute: AppRoute, options?: { replace?: boolean }) => {
      const targetPath = routeToPath(nextRoute);
      if (window.location.pathname !== targetPath) {
        if (options?.replace) {
          window.history.replaceState(null, '', targetPath);
        } else {
          window.history.pushState(null, '', targetPath);
        }
      }
      setRoute(nextRoute);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  return { route, navigate };
}

import { useLayoutEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { TopBar } from './TopBar';
import { BottomNav } from './BottomNav';

export function Layout() {
  const { pathname, search } = useLocation();

  // New screens start at the top
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname, search]);

  return (
    <>
      <TopBar />
      <div className="app-shell">
        <Outlet />
        <footer className="app-footer">
          Spotter&apos;s Field Guide
        </footer>
      </div>
      <BottomNav />
    </>
  );
}

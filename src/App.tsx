import { useLayoutEffect } from 'react';
import { BottomNav, Toast } from './components';
import { DetailPage } from './pages/DetailPage';
import { EditPage } from './pages/EditPage';
import { ListPage } from './pages/ListPage';
import { SearchPage } from './pages/SearchPage';
import { SettingsPage } from './pages/SettingsPage';
import { SharePage } from './pages/SharePage';
import { useRoute, type Route } from './router';
import { StoreProvider, useStore } from './store';

export function App() {
  return (
    <StoreProvider>
      <Screens />
      <Toast />
    </StoreProvider>
  );
}

function Screens() {
  const route = useRoute();
  const { loadError } = useStore();

  // 一覧とさがす以外の画面は、いちばん上から見せる(一覧とさがすは、それぞれ 前の場所にもどす)
  const key = routeKey(route);
  useLayoutEffect(() => {
    if (key !== 'list' && key !== 'search') window.scrollTo(0, 0);
  }, [key]);

  if (loadError) {
    return (
      <div className="page">
        <div className="empty">
          <h2>データを読みこめませんでした</h2>
          <p>{loadError}</p>
          <p>アプリを一度とじて、もう一度開いてみてください。</p>
        </div>
      </div>
    );
  }

  switch (route.name) {
    case 'detail':
      return <DetailPage id={route.id} />;
    case 'new':
      return <EditPage />;
    case 'edit':
      return <EditPage id={route.id} />;
    case 'settings':
      return <SettingsPage />;
    case 'share':
      return <SharePage />;
    case 'search':
      return (
        <>
          <SearchPage />
          <BottomNav active="search" />
        </>
      );
    default:
      return (
        <>
          <ListPage />
          <BottomNav active="list" />
        </>
      );
  }
}

function routeKey(r: Route): string {
  return 'id' in r ? `${r.name}:${r.id}` : r.name;
}

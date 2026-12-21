import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';
import { IN_FRAME_DEMO } from './buildMode.ts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiProvider } from './ApiContext.tsx';
import { AppShell } from './AppShell.tsx';
import { Loading } from './components/States.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { GymPage } from './pages/GymPage.tsx';
import { SectionPage } from './pages/SectionPage.tsx';
import { AllProblemsPage } from './pages/AllProblemsPage.tsx';
import { ProblemPage } from './pages/ProblemPage.tsx';
import { World3DRoute } from './pages/World3DRoute.tsx';
import { LoginPage, SignupPage } from './pages/AuthPages.tsx';
import { MePage } from './pages/MePage.tsx';
import { TrainingPage } from './pages/PlaceholderPages.tsx';
import { RecordPage } from './pages/RecordPage.tsx';
import { VideoEditPage } from './pages/VideoEditPage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';
import { AdminPage } from './pages/AdminPage.tsx';
import { AboutPage } from './pages/AboutPage.tsx';
import { NotFoundPage } from './pages/NotFoundPage.tsx';

// 3D 월드 화면은 three.js를 포함한 별도 묶음. "3D로 보기"를 눌렀을 때만 받음 (FR-6)
const World3DView = lazy(() => import('./pages/World3DView.tsx'));
// 영상 올리기 화면도 따로 (영상 줄이기 라이브러리는 그 안에서 또 따로)
const VideoUploadPage = lazy(() => import('./pages/VideoUploadPage.tsx'));
// 유저 문제 만들기·고치기 (US-013·014)
const ProblemEditorPage = lazy(() => import('./pages/ProblemEditorPage.tsx'));
// 관리 화면 (US-016·017): 세터·관리자만 쓰므로 따로 받음
const AdminReportsPage = lazy(() => import('./pages/AdminReportsPage.tsx'));
const AdminMembersPage = lazy(() => import('./pages/AdminMembersPage.tsx'));
const AdminProblemsPage = lazy(() => import('./pages/AdminProblemsPage.tsx'));
const AdminProblemEditPage = lazy(() => import('./pages/AdminProblemsPage.tsx').then((m) => ({ default: m.AdminProblemEditPage })));
// 사진 세팅 등록 (US-019~023): 벽 맞추기·홀드 찾기 계산이 커서 따로. 3D 비교는 그 안에서 또 따로
const AdminSetNewPage = lazy(() => import('./pages/AdminSetNewPage.tsx'));
const later = (node: ReactNode) => <Suspense fallback={<Loading />}>{node}</Suspense>;
const editor = (
  <Suspense fallback={<Loading />}>
    <ProblemEditorPage />
  </Suspense>
);

const routes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/gym/ara', element: <GymPage /> },
      { path: '/gym/ara/sections/:sectionId', element: <SectionPage /> },
      { path: '/gym/ara/problems', element: <AllProblemsPage /> },
      { path: '/gym/ara/problems/new', element: editor },
      { path: '/gym/ara/problems/:slug', element: <ProblemPage /> },
      { path: '/gym/ara/problems/:slug/edit', element: editor },
      { path: '/record', element: <RecordPage /> },
      {
        path: '/record/video',
        element: (
          <Suspense fallback={<Loading />}>
            <VideoUploadPage />
          </Suspense>
        ),
      },
      { path: '/videos/:id/edit', element: <VideoEditPage /> },
      { path: '/training', element: <TrainingPage /> },
      { path: '/me', element: <MePage /> },
      { path: '/login', element: <LoginPage /> },
      { path: '/signup', element: <SignupPage /> },
      { path: '/u/:nickname', element: <ProfilePage /> },
      { path: '/admin', element: <AdminPage /> },
      { path: '/admin/reports', element: later(<AdminReportsPage />) },
      { path: '/admin/members', element: later(<AdminMembersPage />) },
      { path: '/admin/problems', element: later(<AdminProblemsPage />) },
      { path: '/admin/problems/:slug', element: later(<AdminProblemEditPage />) },
      { path: '/admin/sets/new', element: later(<AdminSetNewPage />) },
      { path: '/admin/*', element: <AdminPage /> },
      { path: '/about', element: <AboutPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/gym/ara/3d',
    element: (
      <World3DRoute>
        <Suspense fallback={<Loading label="3D 벽 불러오는 중…" />}>
          <World3DView />
        </Suspense>
      </World3DRoute>
    ),
  },
];

// 보통은 주소 경로로 화면을 옮김. 아티팩트 프레임 안의 시연판은 주소를 못 바꾸므로 메모리 안에서
const router = IN_FRAME_DEMO ? createMemoryRouter(routes) : createBrowserRouter(routes);

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ApiProvider fallback={<Loading />}>
        <RouterProvider router={router} />
      </ApiProvider>
    </QueryClientProvider>
  );
}

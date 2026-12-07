import { createHashRouter, Navigate, RouterProvider } from 'react-router-dom';
import Layout from './components/Layout';
import BidList from './pages/BidList';
import BidWorkspace from './pages/BidWorkspace';
import Profile from './pages/Profile';
import { usePipelineCommitter } from './data/api';
import { Empty } from './components/ui';

/** 새로 고침해도 보고 있던 입찰·화면이 유지되도록 주소(#/bids/…/2?tab=…)에 위치를 담는다 (FE-00) */
const router = createHashRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <BidList /> },
      { path: '/bids/:bidId', element: <Navigate to="1" replace /> },
      { path: '/bids/:bidId/:screen', element: <BidWorkspace /> },
      { path: '/profile', element: <Profile /> },
      { path: '*', element: <Empty title="페이지를 찾을 수 없습니다" next="상단의 입찰 목록 또는 사업영역 프로필로 이동하세요." /> },
    ],
  },
]);

export default function App() {
  usePipelineCommitter();
  return <RouterProvider router={router} />;
}

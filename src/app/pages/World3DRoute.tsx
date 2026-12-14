// 3D 월드 경로의 가벼운 앞부분: three.js를 받기 전에 WebGL을 쓸 수 있는지 먼저 확인 (US-002)
import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';

function webglOk(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

export function World3DRoute({ children }: { children: ReactNode }) {
  const [ok] = useState(webglOk);
  const [params] = useSearchParams();
  if (ok) return <div className="world-page">{children}</div>;
  const problem = params.get('problem');
  const section = params.get('section');
  const back = problem ? `/gym/ara/problems/${problem}` : section ? `/gym/ara/sections/${section}` : '/gym/ara';
  return (
    <div className="page state-page">
      <h1>이 기기에서는 3D를 볼 수 없어요</h1>
      <p className="muted">브라우저가 WebGL을 지원하지 않거나 꺼져 있어요. 정면도로 볼 수 있어요.</p>
      <Link to={back} className="btn">
        정면도로 돌아가기
      </Link>
    </div>
  );
}

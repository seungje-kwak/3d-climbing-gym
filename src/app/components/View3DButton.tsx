// "3D로 보기": 보조 버튼 (외곽선 + 입체 아이콘 + 글자). 누르면 3D 월드가 그 문제·섹션·홀드·장비를 보는 시점으로 열림
import { Link } from 'react-router';
import { IconCube } from './Icons.tsx';

export function view3dHref(q: { problem?: string; section?: string; holds?: string[]; equipment?: string }) {
  const p = new URLSearchParams();
  if (q.problem) p.set('problem', q.problem);
  if (q.section) p.set('section', q.section);
  if (q.holds?.length) p.set('holds', q.holds.join(','));
  if (q.equipment) p.set('equipment', q.equipment);
  const s = p.toString();
  return `/gym/ara/3d${s ? `?${s}` : ''}`;
}

export function View3DButton(props: Parameters<typeof view3dHref>[0] & { label?: string; small?: boolean }) {
  return (
    <Link to={view3dHref(props)} className={`btn btn-outline${props.small ? ' btn-small' : ''}`} data-testid="view-3d">
      <IconCube size={18} />
      <span>{props.label ?? '3D로 보기'}</span>
    </Link>
  );
}

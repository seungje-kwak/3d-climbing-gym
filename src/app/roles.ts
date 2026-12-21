// 관리 역할 표시와 확인 (US-005·017). 실제 권한은 서버(RLS·서버 함수)가 확인하고, 화면은 안내만
import type { GymRole } from '../domain/account.ts';
import type { Session } from '../api/types.ts';

export const ROLE_LABEL: Record<GymRole, string> = { setter: '세터', admin: '관리자', coach: '코치' };
export const ROLE_ORDER: readonly GymRole[] = ['setter', 'admin', 'coach'];

/** 이 세션이 roles 중 하나를 가졌는지 (비밀번호 세션 조건은 따로) */
export const hasRole = (session: Session | null, roles: readonly GymRole[]) => !!session && session.roles.some((r) => roles.includes(r));

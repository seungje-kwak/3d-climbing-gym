// 예전 주소(/?floor=2F&problem=…, /#comp-1)는 3D 월드의 같은 상태로 넘김 (US-001)
// 라우터가 만들어지기 전에 주소를 바꿔야 하므로 main.tsx에서 App보다 먼저 불러옴
import { legacyRedirect } from './domain/legacy.ts';

import { IN_FRAME_DEMO } from './app/buildMode.ts';

const to = IN_FRAME_DEMO ? null : legacyRedirect(location.pathname, location.search, location.hash);
if (to) history.replaceState(null, '', to);

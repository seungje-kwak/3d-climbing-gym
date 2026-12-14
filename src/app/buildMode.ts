// 아티팩트용 빌드(npm run build:artifact): claude.ai 아티팩트처럼 주소를 바꿀 수 없는 프레임 안에서 도는 시연판.
// 주소 대신 메모리 안에서 화면을 옮기고, 백엔드는 언제나 시연 모드(목)
export const IN_FRAME_DEMO = import.meta.env.MODE === 'artifact';

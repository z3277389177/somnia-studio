export const PUBLIC_CHAT_SESSION_KEY_MAX_LENGTH = 10_000;
// 旧版首页直接使用 UUID，新版用 home: 标明入口。项目与章节有各自的作用域。
export const PUBLIC_CHAT_HOME_SESSION_KEY_PATTERN =
	"^(home:)?[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$";

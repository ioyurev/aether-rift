interface ControlHint {
	readonly label: string;
	readonly detail: string;
}

export interface UiStrings {
	readonly appTitle: string;
	readonly tagline: string;
	readonly rotateTitle: string;
	readonly rotateHint: string;
	readonly statusHeading: string;
	readonly statusBody: string;
	readonly enterMatchDisabled: string;
	readonly enterMatchReason: string;
	readonly fullscreenEnter: string;
	readonly fullscreenExit: string;
	readonly fullscreenUnsupported: string;
	readonly guideToggleShow: string;
	readonly guideToggleHide: string;
	readonly controlsHeading: string;
	readonly p2pHeading: string;
	readonly p2pSummary: string;
	readonly controls: readonly ControlHint[];
}

export const RU_STRINGS: Readonly<UiStrings> = {
	appTitle: "Эфирный Разлом",
	tagline:
		"Мобильная веб-MOBA 5v5 с тремя линиями, ИИ-ботами и P2P-мультиплеером",
	rotateTitle: "Поверните устройство горизонтально",
	rotateHint:
		"Интерфейс арены рассчитан на альбомную ориентацию для управления двумя большими пальцами.",
	statusHeading: "Этап сборки: срез 1 — живая 3-линейная арена",
	statusBody:
		"Доступен тестовый матч на 3-линейной карте с волнами миньонов, башнями, поворотом 180° для красной команды, сенсорным и десктопным управлением. Магазин, лес, боты 5v5 и P2P подключаются в следующих срезах.",
	enterMatchDisabled: "Начать матч",
	enterMatchReason:
		"Базу игра назначает автоматически — союзники всегда отображаются синими внизу слева.",
	fullscreenEnter: "На весь экран",
	fullscreenExit: "Выйти из полного экрана",
	fullscreenUnsupported: "Полный экран не поддерживается браузером",
	guideToggleShow: "Показать справку по управлению и P2P",
	guideToggleHide: "Скрыть справку",
	controlsHeading: "Управление",
	p2pHeading: "Сетевая игра без сервера",
	p2pSummary:
		"Матчи работают напрямую между браузерами через WebRTC (хост-авторитетная схема): один игрок создаёт комнату, остальные входят по короткому коду или через резервный ручной обмен SDP-кодом. На жёстком мобильном NAT сотовых операторов без TURN-релея прямое соединение может не установиться — в таком случае проверьте подключение по Wi-Fi или используйте одиночный матч с ботами.",
	controls: [
		{
			label: "Смартфон (альбомный режим)",
			detail:
				"Левый палец — плавающий джойстик движения; правый — автоатака, кнопки фокуса миньонов и башен, веер умений Q/W/E/R с перетягиванием прицела и зоной отмены.",
		},
		{
			label: "Компьютер",
			detail:
				"Правый клик — перемещение и атака; Q/W/E/R — умения по курсору; B — возврат на базу; Tab — сводка матча.",
		},
		{
			label: "Коммуникация",
			detail:
				"Три тактических пинга (В атаку, Опасность, В пути): короткое нажатие ставит метку на позиции чемпиона, удержание открывает миникарту для выбора точки.",
		},
	],
};

# FamilyTime / Семейный Пульс

Приватная семейная PWA: расписание, дела с чек-листами, семейные профили, напоминания, системные уведомления и виджеты Scriptable.

**Начать работу:** [документация разработки](docs/README.md) → [локальный запуск и проверки](docs/development.md). Правила проекта: [AGENTS.md](AGENTS.md) и [техническое задание](TECHNICAL_SPEC.md).

Frontend: SvelteKit static SPA/PWA, TypeScript, Tailwind и Lucide. Backend: PocketBase с SQLite, JS hooks и Go-расширениями внутри одного процесса. Production на HOSTKEY отдаёт статическую сборку через Caddy; Node используется для разработки, сборки и проверок. См. [архитектуру](docs/technical/architecture.md) и [процедуру выпуска](deploy/GITHUB.md).

Основная ветка — `main`. Локальные базы, пароли, `.env` и временные файлы проверок не публикуются.

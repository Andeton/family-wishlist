-- Язык интерфейса человека. Выбирается в боте, действует и в боте, и в приложении.
alter table members add column lang text not null default 'ru' check (lang in ('ru', 'en'));

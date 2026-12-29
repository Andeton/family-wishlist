-- Оформление каждый выбирает сам; значение проверяем, чтобы в атрибут страницы не попало лишнее.
alter table members add constraint members_theme_check check (theme in ('cork', 'cutout', 'galaxy', 'aurora', 'arcade'));

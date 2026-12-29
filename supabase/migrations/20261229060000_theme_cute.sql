-- Ещё одно оформление: кьюткор.
alter table members drop constraint members_theme_check;
alter table members add constraint members_theme_check check (theme in ('cork', 'cutout', 'galaxy', 'aurora', 'arcade', 'cute'));

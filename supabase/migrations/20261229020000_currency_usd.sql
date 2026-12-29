-- Цены ведём в долларах.
alter table wishes alter column currency set default 'USD';
update wishes set currency = 'USD' where currency = 'RUB';

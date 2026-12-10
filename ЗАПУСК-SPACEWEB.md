# Запуск TURTI на SpaceWeb

Сервер: VPS, **2 ГБ памяти, 30 ГБ диска**, система **Ubuntu 24.04**.
Docker не ставим: на 30 ГБ он забирает место, а магазину он не нужен.

Домен: **turti.ru**

База — один файл на диске. В панели SpaceWeb пункт «создать базу MySQL» не нужен и его лучше не трогать.

---

## 1. Домен

В панели, где куплен turti.ru, добавь две записи типа **A**:

- `turti.ru` → IP сервера
- `www.turti.ru` → тот же IP

IP написан в карточке VPS в SpaceWeb. Подожди 15–30 минут, потом иди дальше.

## 2. Зайти на сервер

SpaceWeb → твой VPS → консоль, либо со своего компьютера:

```bash
ssh root@IP_СЕРВЕРА
```

Дальше команды идут от root. Если пускает только под другим именем — перед каждой командой пиши `sudo`.

## 3. Поставить программы

```bash
apt update
apt install -y curl ca-certificates nginx certbot python3-certbot-nginx
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt install -y nodejs
node -v
```

В ответе должно быть `v24` или новее. Если меньше — остановись и напиши мне.

## 4. Папки

```bash
useradd --system --home /opt/turti --shell /usr/sbin/nologin turti || true
mkdir -p /opt/turti /var/lib/turti/uploads
```

`/var/lib/turti` — здесь будут база и фото. Отдельно от кода, чтобы обновление сайта их не задело.

## 5. Скачать сайт

```bash
apt install -y git
git clone https://github.com/morf1ng/turti-latest.git /opt/turti
cd /opt/turti
npm ci --omit=dev
```

Если GitHub попросит логин, репозиторий ещё закрытый. Тогда сначала открой его или скачай архив и распакуй в `/opt/turti`.

## 6. Ключи

```bash
cp /opt/turti/.env.example /opt/turti/.env
nano /opt/turti/.env
```

Обязательно заполни:

- `ADMIN_KEY` — тот же пароль, что в файле `admin.html` в строке `PASSWORD`. Без этого админка не откроется.
- `SITE_URL=https://turti.ru` — уже стоит.
- `DATABASE_PATH` и `UPLOAD_DIR` — уже стоят, не меняй.

Остальное (ЮKassa, СДЭК, Telegram) можно дописать потом. Пустые строки не мешают: сайт откроется, оплата картой заработает, когда ключи появятся.

Сохрани файл в nano: Ctrl+O, Enter, Ctrl+X.

```bash
chown -R turti:turti /opt/turti /var/lib/turti
chmod 600 /opt/turti/.env
```

## 7. База — создавать руками не нужно

MySQL, PostgreSQL и кнопка «Создать базу» в панели SpaceWeb здесь не используются.

При первом запуске программа сама создаёт файл:

`/var/lib/turti/turti.sqlite`

Внутри него заказы, отзывы, очередь напоминаний. Файл маленький: даже тысяча заказов — это мегабайты, не гигабайты.

Проверка после шага 8:

```bash
ls -lh /var/lib/turti/turti.sqlite
```

Если файл есть и размер больше нуля — база создана.

Фото и видео отзывов лежат рядом, в `/var/lib/turti/uploads`. Одно видео не больше **40 МБ**. Если на диске останется меньше 2 ГБ, загрузка сама закроется, чтобы сервер не встал.

## 8. Запустить сайт

```bash
cp /opt/turti/deploy/turti.service /etc/systemd/system/turti.service
systemctl daemon-reload
systemctl enable --now turti
systemctl status turti
```

В статусе должно быть `active (running)`. Если красное — смотри текст:

```bash
journalctl -u turti -n 40 --no-pager
```

## 9. Открыть сайт наружу и включить https

```bash
cp /opt/turti/deploy/nginx-turti.conf /etc/nginx/sites-available/turti
ln -sf /etc/nginx/sites-available/turti /etc/nginx/sites-enabled/turti
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx
certbot --nginx -d turti.ru -d www.turti.ru
```

Certbot спросит почту и согласие. В конце выбери перенаправление на https.

В панели SpaceWeb открой порты **22**, **80** и **443**. Порт 3000 наружу не открывай: сайт смотрит только внутрь сервера, снаружи к нему ходит nginx.

Проверка: в браузере открой https://turti.ru и https://turti.ru/admin

## 10. Оплата, когда будет договор ЮKassa

В кабинете ЮKassa укажи адрес уведомлений:

`https://turti.ru/api/pay-webhook`

Событие: `payment.succeeded`.

Ключи магазина впиши в `.env` (`YOOKASSA_SHOP_ID`, `YOOKASSA_SECRET_KEY`) и перезапусти:

```bash
systemctl restart turti
```

## 11. Диск 30 ГБ

Не ставь панель ISPmanager и Docker. Не копируй папку `uploads` второй раз на этот же диск.

Раз в неделю ночью сделай копию базы. Она крошечная:

```bash
systemctl stop turti
cp /var/lib/turti/turti.sqlite /root/turti-backup.sqlite
systemctl start turti
```

Старую копию в `/root` просто заменяй новой. Две копии заказов на одном диске не храни пачкой.

Посмотреть, сколько места осталось:

```bash
df -h /
```

## 12. Обновить сайт потом

На своём компьютере изменения должны уже лежать на GitHub. На сервере:

```bash
cd /opt/turti
git pull
npm ci --omit=dev
chown -R turti:turti /opt/turti
systemctl restart turti
```

Файл `.env` и база при этом не стираются.

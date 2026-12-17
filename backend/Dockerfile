FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
RUN apt-get update && apt-get install -y --no-install-recommends libpq5 postgresql-client \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 1000 tracking
WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY --chown=tracking:tracking . .
RUN DJANGO_DEBUG=1 python manage.py collectstatic --noinput >/dev/null \
    && mkdir -p /data/private && chown -R tracking:tracking /data
USER tracking
EXPOSE 8000
CMD ["sh", "-c", "python manage.py migrate --noinput && python manage.py createcachetable && exec gunicorn config.wsgi:application --bind 0.0.0.0:8000 --workers 3 --threads 2 --timeout 120 --access-logfile -"]

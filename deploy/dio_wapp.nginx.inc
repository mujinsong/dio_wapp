location = /dio_wapp/healthz {
    proxy_pass http://127.0.0.1:8888/healthz;
    proxy_connect_timeout 3s;
    proxy_read_timeout 5s;
    proxy_hide_header Cache-Control;
    add_header Cache-Control "no-store" always;
}

location ^~ /dio_wapp/api/v1/ {
    client_max_body_size 64k;
    proxy_pass http://127.0.0.1:8888/api/v1/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header Connection "";
    proxy_connect_timeout 3s;
    proxy_read_timeout 20s;
    proxy_hide_header Cache-Control;
    proxy_hide_header X-Content-Type-Options;
    add_header Cache-Control "no-store" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;
}

location = /dio_wapp/web {
    return 301 /dio_wapp/web/;
}

location ^~ /dio_wapp/web/assets/ {
    alias /var/www/dio_wapp/web/assets/;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
    add_header X-Content-Type-Options nosniff always;
    try_files $uri =404;
}

location ^~ /dio_wapp/web/ {
    alias /var/www/dio_wapp/web/;
    add_header Cache-Control "no-cache" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;
    try_files $uri $uri/ /dio_wapp/web/index.html;
}

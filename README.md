# Jucy Lima Ateliê — Sistema de Gestão

Sistema web completo para gestão do **Jucy Lima Ateliê** construído exclusivamente em **PHP 8+, HTML5, CSS3 e JavaScript puro (ES6+)** com banco de dados **MySQL / MariaDB** — sem Node.js, sem React, sem Java e sem dependências de build.

## Stack Técnica
- **Backend:** PHP 8.1+ (PDO + MySQL/MariaDB)
- **Frontend:** HTML5 + CSS3 + JavaScript ES Modules (`/assets/js/`)
- **Banco de Dados:** MySQL 8+ / MariaDB 10.6+ (`db/schema_mysql.sql`)

## Como executar localmente
1. Copie `.env.example` para `.env` e configure as credenciais do MySQL/MariaDB (`DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASS`).
2. Execute a instalação inicial do banco de dados:
   ```bash
   php db/setup.php
   ```
3. Inicie o servidor web embutido do PHP:
   ```bash
   php -S 0.0.0.0:8080 -t . router.php
   ```
4. Acesse `http://localhost:8080` no navegador.

## Testes automatizados
```bash
php tests/run_tests.php
```

## Publicação em hospedagem compartilhada (HostGator / cPanel)
1. Envie todos os arquivos do projeto para `public_html/` (ou subpasta desejada), mantendo `.htaccess`, `index.html`, `router.php`, `api/`, `assets/`, `config/`, `db/`, `services/`, `utils/` e `storage/produtos_uploads/`.
2. Crie o banco MySQL no cPanel e importe `db/schema_mysql.sql`.
3. Configure `.env` com os dados do banco do servidor e `APP_ENV=production`.
4. Garanta permissão de escrita (`755` ou `775`) na pasta `storage/produtos_uploads/` para salvar as fotos dos produtos.
5. **Backup:** faça periodicamente backup tanto do banco MySQL quanto da pasta `storage/produtos_uploads/`.

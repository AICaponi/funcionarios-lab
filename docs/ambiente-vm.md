# Ambiente das VMs do centro de tecnologia (o que as fotos mostram)

Fotos em `WhatsApp Image 2026-11-25 at 11.00.*` (5 arquivos), tiradas em 25/11/2026 na máquina virtual usada pelo centro.

## Máquina

- **Hostname:** `SRVPRODDEV06` · grupo de trabalho `WORKGROUP`
- **SO:** Windows Server 2019 Datacenter (64-bit, x64)
- **CPU:** 2× Intel Xeon Silver 4214R @ 2.40 GHz · **RAM:** 32 GB · VMware Tools
- **Agente de segurança:** TrendAI Deep Security Agent
- **Acesso:** WinSCP 6.1.2, FileZilla 3.69.3 na área de trabalho

## Programas instalados (Apps & features)

| Categoria | Itens |
|---|---|
| **PHP / web** | Laragon 6.0.0, XAMPP, Composer 3.07 MB, IIS 10.0 Express, Microsoft Web Deploy 4.0 |
| **Java** | Java 8 Update 401, Java(TM) SE Development Kit 21.0.2 (64-bit), IntelliJ IDEA 2025.3, Apache Tomcat 10.1 (Tomcat10), Android Studio |
| **.NET / C#** | Visual Studio Community 2022, Microsoft .NET SDK 8.0.303, Azure Authoring Tools / Compute Emulator / Libraries for .NET, Azure PowerShell, Microsoft Help Viewer 2.3, Microsoft Edge WebView2 Runtime |
| **Banco (Microsoft)** | Microsoft SQL Server 2019 LocalDB, SQL Server Management Studio 19.3, Microsoft ODBC Driver 17 for SQL Server, OLE DB Driver for SQL Server, System CLR Types for SQL Server 2019 |
| **Banco (MySQL / geral)** | MySQL Installer, MySQL Server 8.0, HeidiSQL 12.6.0.6765, DBeaver 23.3.2, Azure Data Studio 650 MB |
| **JavaScript / Node** | Node.js 97 MB |
| **Python** | Python Launcher (1.48 MB) |
| **Containers** | Docker Desktop |
| **Versionamento** | Git |
| **Outros** | Google Chrome, Mozilla Firefox (x64 pt-BR), Notepad++ (64-bit x64), LibreOffice 25.8.1.1, Foxit PDF Reader, WinSCP 6.1.2, FileZilla 3.69.3, TrendAI Deep Security Agent, VMware Tools, Windows SDK / AddOn, VS 2010 Tools for Office Runtime, Visual Studio Installer, Visual C++ Redistributables (2008, 2013, 2015-2022 x64/x86) |

Ícones na área de trabalho: DBeaver, FileZilla, Firefox, Chrome, HeidiSQL, IntelliJ IDEA 2025.3, Laragon, LibreOffice 25.8, WinSCP, Server Manager, Lixeira.

## Mapa: ferramenta da VM → uso nesta entrega

| Ferramenta da VM | Uso nesta entrega | Status |
|---|---|---|
| IntelliJ IDEA 2025.3 + JDK 21 | Stack Java (`apis/java/Api.java`) | ✅ usado (aqui com javac/JDK 21) |
| Visual Studio 2022 + .NET SDK 8 | Stack C#/ASP.NET Core (`apis/dotnet`) | ✅ usado (aqui com `dotnet` CLI 8.0.428) |
| Node.js | Stack Express (`apis/node`) | ✅ usado (Node 26; na VM a versão instalada deve ser verificada) |
| Python Launcher | Stack Flask + seed + testes de contrato | ✅ usado (Python 3.13) |
| Laragon / XAMPP / Composer | Stack PHP 8.4 puro (`apis/php`) — não exige Laragon, mas ele serve de runtime Apache/MySQL e PHP na VM | ✅ PHP usado; Laragon/XAMPP não necessário |
| MySQL Server 8.0 + HeidiSQL + DBeaver | Alvo do `spec/schema_mysql.sql` (DDL/triggers/views) e do seed; inspeção das tabelas | 🧩 script pronto, executar na VM |
| Tomcat 10.1 | Alternativa de runtime web Java (Jakarta EE) — não usada (HttpServer embutido) | 🗺️ |
| SQL Server 2019 LocalDB + SSMS 19.3 + Azure Data Studio | Alvo da stack .NET quando sair do SQLite (`UseSqlServer` + EF Core) | 🗺️ (aqui SQLite) |
| Android Studio | Emulador para o app mobile futuro | 🗺️ |
| Docker Desktop | `infra/docker-compose.yml` (MySQL, Postgres, Mongo, Redis, Oracle Free) | 🧩 compose pronto; daemon não rodou aqui |
| Git | Versionamento do repositório | ✅ usado |
| Chrome / Firefox | Teste da SPA e DevTools | ✅ (equivalente: Edge/Chrome local) |
| LibreOffice 25.8 | Leitura da planilha `Conhecimentos_Gustavo` (ODS) | ✅ (aqui via parsing do ODS) |
| WinSCP / FileZilla | Deploy por SFTP de uma stack para servidor Linux | 🗺️ |
| Notepad++, Foxit | Apoio | — |

## O que NÃO está na VM (e foi necessário instalar ou contornar)

- **SQLite** — já vem embutido em PHP (`pdo_sqlite`), Python e Node 26 (`node:sqlite`); no .NET e Java foi adicionado via pacote/jar. Foi o denominador comum para rodar 5 stacks sem servidor de banco.
- **Pacotes instalados via gerenciadores nesta máquina:** `faker`, `flask` (pip), `express` (npm), `Microsoft.Data.Sqlite` (NuGet), `sqlite-jdbc` e `gson` (jars Maven Central).
- **Ausentes na VM e no roadmap:** PostgreSQL, MongoDB, Redis, Oracle Database (o centro usa Oracle fora dessa imagem), Flutter/Dart, Figma, Postman/Insomnia, VS Code.

## Observações práticas para rodar na VM

1. PHP: `php -v` — o XAMPP/Laragon costuma trazer PHP 8.x; o código exige PHP **≥ 8.1** (usa `never`, `str_contains`, enums não). Se o PHP do XAMPP for antigo, use o PHP 8.4 via winget/zip.
2. Node 26 é necessário para `node:sqlite` nativo; se a VM tiver Node < 22, instale `better-sqlite3` ou atualize o Node (a VM tem Node.js instalado, versão a confirmar).
3. Portas usadas: **8080** (PHP/SPA), **3001** (Node), **5000** (Flask), **5080** (.NET), **7070** (Java). Laragon/XAMPP não devem estar ocupando 8080; MySQL em 3306 é opcional.
4. Oracle: usar SQLcl/SQL Developer ou o perfil `oracle` do compose (`gvenzl/oracle-free:23-slim`) e seguir `db/oracle/README.md`.

# TrophyHub v2 🏆

Launcher desktop minimalista para **Windows** inspirado no **Arc / Zen Browser** e no **GOG Galaxy**, combinando **Electron + React + Tailwind CSS + Lucide Icons** na interface com **Python + FastAPI + SQLite** no backend local.

---

## Como Rodar no Windows

Basta dar duplo clique em **`start_trophyhub.bat`** ou rodar no PowerShell:

```powershell
# Iniciar o TrophyHub Desktop
.\.venv\Scripts\python.exe main.py
```

### Instalação do Zero (para amigos testando em outro PC)

Requisitos: **Python 3.11+** e **Node.js 20+**.

```powershell
# 1. Ambiente Python
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt

# 2. Interface Desktop (Electron + React + Tailwind)
cd desktop
npm install
npm run build
cd ..

# 3. Abrir o app
.\.venv\Scripts\python.exe main.py
```

---

## Principais Recursos (v2)

- **Design Minimalista com Blur & Cores Dinâmicas:** Barra lateral flutuante translúcida estilo **Arc / Zen Browser** (com modo compacto Zen e busca rápida `Ctrl + K`), além de iluminação ambiente dinâmica extraída automaticamente da cor dominante da capa de cada jogo.
- **Conexão Steam 1-Clique (Estilo GOG Galaxy):** Clique em **Conectar com a Steam** para entrar escaneando o **QR Code do Steam Guard** na janela oficial isolada da Valve (protegida localmente com criptografia **Windows DPAPI**), sem precisar de API Key nem perfil público — ou use a detecção local instantânea da Steam instalada no PC.
- **Launcher Unificado:** Detecta automaticamente seus jogos da Steam instalados no disco para iniciar com 1 clique pelo botão **`▶ Jogar`**, além de status de progresso (`Jogando`, `Na Fila`, `Zerado`, `★ Platinado`, `Pausado`).
- **Alta Performance (200 a 2.000+ jogos):** Sincronização paralela em segundo plano, busca em lote de capas de jogos novos da Steam (`IStoreBrowseService`) e renderização acelerada por GPU a 60/120 FPS.
- **Caça à Platina Offline:** Filtros de conquistas, marcação de conquistas **Perdíveis** e **Em Foco**, botão rápido **Guia ↗** e caderno pessoal de notas/links salvos em SQLite (`data/trophyhub.db`) com backups locais.

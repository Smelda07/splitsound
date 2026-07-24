#!/bin/bash

# Zkontroluje, zda je nainstalován tmux, pokud ne, nainstaluje ho
if ! command -v tmux &> /dev/null; then
    echo "Instaluji tmux..."
    sudo apt update && sudo apt install -y tmux
fi

SESSION="splitsound"

# Zkontroluje, zda session už běží
tmux has-session -t $SESSION 2>/dev/null

if [ $? != 0 ]; then
    echo "Spouštím session..."
    
    # 1. Nová session (backend)
    tmux new-session -d -s $SESSION -n "backend"
    tmux send-keys -t $SESSION:0 "source .venv/bin/activate && cd backend && uvicorn app.main:app --reload" C-m

    # 2. Okno pro workera
    tmux new-window -t $SESSION -n "worker"
    tmux send-keys -t $SESSION:1 "source .venv/bin/activate && python3 worker/worker.py" C-m

    # 3. Okno pro frontend
    tmux new-window -t $SESSION -n "frontend"
    tmux send-keys -t $SESSION:2 "cd frontend && npm run dev" C-m
fi

# Připojení k session
tmux attach-session -t $SESSION
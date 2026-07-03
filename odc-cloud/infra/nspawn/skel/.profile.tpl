# ~/.profile: executed for login shells (SSH).

export HOME="${HOME:-/workspace}"

if [ -n "${BASH_VERSION:-}" ]; then
    if [ -f "$HOME/.bashrc" ]; then
        . "$HOME/.bashrc"
    fi
fi

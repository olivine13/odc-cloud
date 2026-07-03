# ~/.bashrc: executed by bash(1) for non-login shells.

case $- in
    *i*) ;;
      *) return;;
esac

export HOME="${HOME:-/workspace}"

shopt -s histappend checkwinsize 2>/dev/null || true
HISTCONTROL=ignoreboth
HISTSIZE=1000
HISTFILESIZE=2000

[ -f /etc/bash.bashrc ] && . /etc/bash.bashrc

# WebSSH：git log 经 less 分页时中文异常
export LESSCHARSET=utf-8
export LESS=-R
if command -v git >/dev/null 2>&1; then
    git config --global pager.log false 2>/dev/null || true
    git config --global i18n.commitEncoding utf-8 2>/dev/null || true
    git config --global i18n.logOutputEncoding utf-8 2>/dev/null || true
fi

# 用户工具（nvm、pyenv 等）请在下方追加

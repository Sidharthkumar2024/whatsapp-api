#!/bin/sh
# Installs the nightly database copy and stricter sign-in rules. Safe to run again.
# Password sign-in stays on: the hosting company's web terminal needs it.
set -eu
[ "$(id -u)" = 0 ] || { echo "Run as root"; exit 1; }
here=$(cd "$(dirname "$0")" && pwd)

install -m 700 "$here/nightly-backup.sh" /usr/local/sbin/nexaflow-nightly-backup
cat > /etc/systemd/system/nexaflow-backup.service <<'U'
[Unit]
Description=Nexadly nightly database copy
After=docker.service
Requires=docker.service
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/nexaflow-nightly-backup
U
cat > /etc/systemd/system/nexaflow-backup.timer <<'U'
[Unit]
Description=Run the Nexadly database copy every night (2 am India time)
[Timer]
OnCalendar=*-*-* 20:30:00 UTC
Persistent=true
[Install]
WantedBy=timers.target
U
systemctl daemon-reload
systemctl enable --now nexaflow-backup.timer

# The first value sshd reads wins, so this file sorts before the others.
ssh=/etc/ssh/sshd_config.d/10-nexadly.conf
printf 'MaxAuthTries 4\nLoginGraceTime 30\nX11Forwarding no\n' > "$ssh"
if sshd -t; then systemctl reload ssh; else rm -f "$ssh"; echo "sshd rejected the rules; nothing changed"; exit 1; fi

# Each repeat offence doubles the ban, up to a week.
cat > /etc/fail2ban/jail.d/nexadly-sshd.local <<'U'
[sshd]
enabled = true
backend = systemd
maxretry = 4
findtime = 30m
bantime = 2h
bantime.increment = true
bantime.maxtime = 1w
ignoreip = 127.0.0.1/8 ::1
U
fail2ban-client -t >/dev/null && fail2ban-client reload >/dev/null
echo "Done"

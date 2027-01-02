# t3.sh: installs T3 Code, which runs in the background and lets you use your
# coding agents from your phone or a browser, and connects it to your devices
# with T3 Connect, which needs no open ports.

T3_APP_URL=https://t3.codes/mobile # T3 Code's phone app, in the App Store or Google Play
T3_DESKTOP_URL=https://t3.codes/download # T3 Code's desktop app
T3_SETTINGS=.t3/userdata/settings.json # in your home folder
T3_LOGIN=.t3/userdata/secrets/cloud-cli-oauth-token.bin # in your home folder: T3 Connect's login
PROJECTS_DIR=dev # in your home folder, where T3 Code adds projects

# Run as the user, even if T3 Code isn't installed. Existing checkouts stay
# where they are so open projects and linked worktrees keep working.
make_project_dirs() {
  step "Make ~/$PROJECTS_DIR, ~/prod and ~/bin"
  local dir
  for dir in "$HOME/$PROJECTS_DIR" "$HOME/prod" "$HOME/bin"; do
    [[ -d $dir ]] || run mkdir -p "$dir"
    [[ -O $dir && -w $dir && -x $dir ]] || fail "$dir must be owned and writable by $(id -un)."
  done
  ok "Develop in ~/$PROJECTS_DIR, deploy from ~/prod and install commands in ~/bin."
}

# enable_linger USER: has systemd start USER's services at boot, and keep them
# running when USER isn't logged in, as T3 Code runs as one. Runs as root.
enable_linger() {
  step "Keep $1's services running when $1 isn't logged in, for T3 Code"
  [[ -e /var/lib/systemd/linger/$1 ]] || run loginctl enable-linger "$1"
  ok "$1's services start when the server does."
}

# setup_t3: installs T3 Code, in ~/.t3 with t3 in ~/.local/bin, then has it
# run in the background, connected to your devices with T3 Connect, which logs
# in with a code. Runs as your user.
setup_t3() {
  step "Install T3 Code, and connect it to your devices"
  local t3=$HOME/.local/bin/t3
  if [[ ! -x $t3 ]]; then
    info "T3 Code lets you use your coding agents from your phone, or any browser at app.t3.codes. It runs here in the background, and T3 Connect lets your devices reach it without opening any ports."
    if ! run_installer https://t3.codes/install.sh setsid -w sh SCRIPT || [[ ! -x $t3 ]]; then
      warn "T3 Code couldn't install, as it says above. Run rembox setup again later."
      checklist warn "T3 Code didn't install"
      return
    fi
  fi
  t3_settings
  if t3_connected "$t3"; then
    ok "T3 Code $(version_of "$t3") runs in the background, and your devices reach it through T3 Connect$(t3_account). To get its phone app: $T3_APP_URL, or its desktop app: $T3_DESKTOP_URL"
    checklist ok "T3 Code $(version_of "$t3"), connected with T3 Connect$(t3_account)"
    t3_publish "$t3"
    return
  fi
  info "T3 Connect logs in with a code: open the link it shows on any device, check the code matches, and approve."
  log_in "t3 up --connect --no-lan" "$t3" up --connect --no-lan
  if ! t3_connected "$t3"; then
    checklist warn "T3 Code $(version_of "$t3"), not connected to T3 Connect"
    return
  fi
  ok "T3 Code $(version_of "$t3") runs in the background, and your devices reach it through T3 Connect$(t3_account)."
  checklist ok "T3 Code $(version_of "$t3"), connected with T3 Connect$(t3_account)"
  t3_publish "$t3"
  # Save the phone instructions for the end of rembox setup, like the checklist.
  local line
  phone_instructions | while IFS= read -r line; do
    printf '\e]rembox;phone=%s\a\n' "$line"
  done
}

# setup_t3_browser USER: lets T3's shared browser start its Chromium sandbox
# on hosts where AppArmor restricts user namespaces. Runs as root.
setup_t3_browser() {
  local restriction=/proc/sys/kernel/apparmor_restrict_unprivileged_userns
  [[ -r $restriction && $(<"$restriction") == 1 ]] || return 0

  local home t3 profile=t3-chrome-headless-shell
  home=$(getent passwd "$1" | cut -d: -f6)
  t3=$home/.local/bin/t3
  [[ -x $t3 ]] || return 0

  step "Allow T3 Code's shared browser to use its sandbox"
  if [[ -f /etc/apparmor.d/$profile ]] && grep -q "^$profile (" /sys/kernel/security/apparmor/profiles 2>/dev/null; then
    ok "T3 Code's browser profile is installed and loaded."
  elif ! run "$t3" browser setup --base-dir "$home/.t3"; then
    warn "T3 Code couldn't set up its browser sandbox. Check the error above and run rembox setup again."
    checklist warn "T3 Code's browser sandbox setup failed"
    return
  fi
  checklist ok "AppArmor allows T3 Code's browser sandbox"
}

# t3_publish T3: has T3 Code publish what your agents are doing through T3
# Connect, which is off until you turn it on, so its phone app gets push
# notifications and Live Activities. Runs after T3 Code connects.
t3_publish() {
  if ! "$1" connect status 2>/dev/null | grep -q '^ *Publish agent activity: enabled'; then
    if ! run "$1" connect publish; then
      warn "T3 Code couldn't turn on push notifications, as it says above. To try again: t3 connect publish"
      checklist warn ", without push notifications"
      return
    fi
  fi
  ok "T3 Code sends your phone push notifications about your agents."
  checklist ok ", with push notifications"
}

# t3_connected T3: succeeds if T3 Code runs in the background, with T3 Connect.
t3_connected() {
  "$1" status --json 2>/dev/null | jq -e '.service.installed and .connect.enabled' >/dev/null
}

# t3_account: " as EMAIL", the account T3 Connect logged in to, or nothing.
# Only t3 connect login says it, and it logs in if it isn't, so it's read from
# the login t3 keeps, which holds it, from the login's ID token, as identity.
t3_account() {
  local account
  account=$(jq -r '.identity // empty' "$HOME/$T3_LOGIN" 2>/dev/null) || true
  [[ -z $account ]] || printf ' as %s' "$account"
}

# t3_settings: sets T3 Code to add projects in ~/PROJECTS_DIR, start new
# threads in their own git worktree, and turns on Pi and OpenCode, which are
# off until you turn them on, if they're installed. Its cleanup deletes a
# worktree once its pull request merges, its thread is deleted, or its thread
# has been idle for 2 days, unless it has uncommitted changes, keeping its
# branch, and deletes browser artifacts and old logs after a week. Settings
# you've changed stay as they are.
t3_settings() {
  local file=$HOME/$T3_SETTINGS old new pi=false opencode=false
  [[ -x $HOME/.local/bin/pi ]] && pi=true
  [[ -x $HOME/.opencode/bin/opencode ]] && opencode=true
  old='{}'
  if [[ -e $file ]] && ! old=$(jq . "$file"); then
    warn "$file isn't valid JSON, so rembox leaves it as it is."
    return
  fi
  # shellcheck disable=SC2016,SC2088 # $pi and $opencode are jq's; ~ is for T3 Code
  new=$(jq --arg dir "~/$PROJECTS_DIR" --argjson pi "$pi" --argjson opencode "$opencode" '
    if .addProjectBaseDirectory == "~/work" then .addProjectBaseDirectory = $dir
    else .addProjectBaseDirectory //= $dir end
    | .defaultThreadEnvMode //= "worktree"
    | .storageCleanup //= {worktreeAfterDays: 2, worktreeOnMerge: true, worktreeOnDelete: true,
        browserArtifactsAfterDays: 7, logsAfterDays: 7}
    | if $pi then .providerInstances.pi //= {driver: "pi", enabled: true} else . end
    | if $opencode then .providerInstances.opencode //= {driver: "opencode", enabled: true} else . end' <<<"$old")
  if [[ $new != "$old" ]]; then
    [[ -d ${file%/*} ]] || run mkdir -p "${file%/*}"
    put "$file" 600 "$new"
  fi
}

# phone_instructions: how to connect the app, with its download QR code last.
phone_instructions() {
  info "Get the T3 Code desktop app at $T3_DESKTOP_URL"
  step "Set up T3 Code on your phone"
  info "Scan the QR code or open $T3_APP_URL to install T3 Code."
  info "Then sign in to T3 Connect with the same account and choose $HOSTNAME."
  printf '\n'
  qrencode -t ANSIUTF8 -m 2 "$T3_APP_URL" | sed 's/^/    /'
}

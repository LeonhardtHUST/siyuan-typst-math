/* E5-01/task-37: Linux x86-64 inspection only. No launch or setup code.
 * See DESIGN.md: a zero exit is local evidence, not authorization.
 */
#define _GNU_SOURCE
#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <linux/magic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/statfs.h>
#include <sys/types.h>
#include <unistd.h>

#if !defined(__linux__) || !defined(__x86_64__) || defined(__ILP32__)
#error Native Linux x86-64 only
#endif

#define ID 45001UL
#define LEN(a) (sizeof(a) / sizeof((a)[0]))
#define DIES_UNLESS(ok, what) do { if (!(ok)) fail(what); } while (0)

static void fail(const char *what) {
    fprintf(stderr, "BLOCKED (local preflight): %s\n", what);
    exit(1);
}

static const char *const env[] = {
    "HOME=/run/home", "XDG_CONFIG_HOME=/run/config", "XDG_CACHE_HOME=/run/cache",
    "XDG_DATA_HOME=/run/data", "XDG_STATE_HOME=/run/state", "XDG_RUNTIME_DIR=/run/runtime",
    "TMPDIR=/run/tmp", "LANG=C", "LC_ALL=C", "TZ=UTC0"
};
static const char *const scratch[] = {
    "cwd", "home", "config", "cache", "data", "state", "runtime", "tmp", "fixture"
};

static void exact_env(char **p) {
    unsigned seen = 0;
    for (; *p; ++p) {
        size_t i = 0;
        while (i < LEN(env) && strcmp(*p, env[i])) ++i;
        DIES_UNLESS(i < LEN(env) && !(seen & (1U << i)), "environment");
        seen |= 1U << i;
    }
    DIES_UNLESS(seen == (1U << LEN(env)) - 1, "environment incomplete");
}

/* Also used for the FD directory; ignore only this listing's own FD. */
static void names(const char *path, const char *const *want, size_t n, int fds) {
    DIR *d = opendir(path);
    DIES_UNLESS(d, path);
    char own[32];
    if (fds) {
        int fd = dirfd(d);
        DIES_UNLESS(fd >= 3, path);
        snprintf(own, sizeof own, "%d", fd);
    }
    unsigned seen = 0;
    for (;;) {
        errno = 0;
        const struct dirent *e = readdir(d);
        if (!e) { DIES_UNLESS(!errno, path); break; }
        if (!strcmp(e->d_name, ".") || !strcmp(e->d_name, "..") ||
            (fds && !strcmp(e->d_name, own))) continue;
        size_t i = 0;
        while (i < n && strcmp(e->d_name, want[i])) ++i;
        DIES_UNLESS(i < n && !(seen & (1U << i)), path);
        seen |= 1U << i;
    }
    DIES_UNLESS(seen == (1U << n) - 1 && !closedir(d), path);
}

static void stdio_pipes(void) {
    static const char *const stdio[] = { "0", "1", "2" };
    struct stat s[3];
    for (int i = 0; i < 3; ++i) {
        char path[32], target[64];
        snprintf(path, sizeof path, "/proc/self/fd/%d", i);
        ssize_t n = readlink(path, target, sizeof target - 1);
        DIES_UNLESS(n > 7 && n < (ssize_t)sizeof target - 1, "FD target");
        target[n] = '\0';
        int fl = fcntl(i, F_GETFL);
        int fdfl = fcntl(i, F_GETFD);
        DIES_UNLESS(!strncmp(target, "pipe:[", 6) && target[n - 1] == ']' &&
                    fl >= 0 && (fl & O_ACCMODE) == (i ? O_WRONLY : O_RDONLY) &&
                    fdfl == 0 && !fstat(i, &s[i]) && S_ISFIFO(s[i].st_mode), "stdio pipe");
        for (int j = 0; j < i; ++j)
            DIES_UNLESS(s[j].st_dev != s[i].st_dev || s[j].st_ino != s[i].st_ino,
                        "stdio pipes must be distinct");
    }
    names("/proc/self/fd", stdio, LEN(stdio), 1);
}

static int option(const char *list, const char *key) {
    size_t n = strlen(key);
    for (const char *p = list; p; ) {
        const char *end = strchr(p, ',');
        if ((end ? (size_t)(end - p) : strlen(p)) == n && !memcmp(p, key, n)) return 1;
        p = end ? end + 1 : NULL;
    }
    return 0;
}

static void mounts(void) {
    FILE *f = fopen("/proc/self/mountinfo", "re");
    DIES_UNLESS(f, "mountinfo");
    char *line = NULL;
    size_t cap = 0;
    unsigned seen = 0;
    while (getline(&line, &cap, f) >= 0) {
        char *save = NULL, *t[10];
        for (size_t i = 0; i < LEN(t); ++i) {
            t[i] = strtok_r(i ? NULL : line, " \n", &save);
            DIES_UNLESS(t[i], "mountinfo fields");
        }
        /* No propagation/optional fields; each mount must expose its fs root. */
        DIES_UNLESS(!strtok_r(NULL, " \n", &save) && !strcmp(t[6], "-") &&
                    !strcmp(t[3], "/"), "mountinfo shape/private mounts");
        unsigned kind = !strcmp(t[4], "/") ? 1 : !strcmp(t[4], "/run") ? 2 :
                        !strcmp(t[4], "/proc") ? 4 : 0;
        const char *type = kind == 1 ? "squashfs" : kind == 2 ? "tmpfs" : "proc";
        const char *rw = kind == 2 ? "rw" : "ro";
        DIES_UNLESS(kind && !(seen & kind) && !strcmp(t[7], type) &&
                    option(t[5], rw) && option(t[5], "nodev") && option(t[5], "nosuid") &&
                    option(t[5], "noexec") == (kind != 1), "mount allowlist/flags");
        if (kind == 4)
            DIES_UNLESS(option(t[9], "subset=pid") &&
                        (option(t[9], "hidepid=2") || option(t[9], "hidepid=invisible")),
                        "proc visibility");
        seen |= kind;
    }
    DIES_UNLESS(feof(f) && !ferror(f) && seen == 7 && !fclose(f), "mount inventory");
    free(line);
}

static void status(void) {
    static const struct { const char *key; unsigned n, base; unsigned long value; } rule[] = {
        {"Uid:",4,10,ID}, {"Gid:",4,10,ID}, {"Groups:",0,10,0}, {"Umask:",1,8,077},
        {"CapInh:",1,16,0}, {"CapPrm:",1,16,0}, {"CapEff:",1,16,0},
        {"CapBnd:",1,16,0}, {"CapAmb:",1,16,0}, {"NoNewPrivs:",1,10,1},
        {"Seccomp:",1,10,2}, {"Threads:",1,10,1}, {"TracerPid:",1,10,0}
    };
    FILE *f = fopen("/proc/self/status", "re");
    DIES_UNLESS(f, "status");
    char *line = NULL;
    size_t cap = 0;
    unsigned seen = 0;
    while (getline(&line, &cap, f) >= 0) {
        for (size_t i = 0; i < LEN(rule); ++i) {
            size_t k = strlen(rule[i].key);
            if (strncmp(line, rule[i].key, k)) continue;
            DIES_UNLESS(!(seen & (1U << i)), rule[i].key);
            seen |= 1U << i;
            char *p = line + k;
            for (unsigned j = 0; j < rule[i].n; ++j) {
                while (isspace((unsigned char)*p)) ++p;
                DIES_UNLESS(isxdigit((unsigned char)*p), rule[i].key);
                char *end;
                errno = 0;
                unsigned long v = strtoul(p, &end, (int)rule[i].base);
                DIES_UNLESS(!errno && end != p && v == rule[i].value &&
                            isspace((unsigned char)*end), rule[i].key);
                p = end;
            }
            while (isspace((unsigned char)*p)) ++p;
            DIES_UNLESS(!*p, rule[i].key);
        }
    }
    DIES_UNLESS(feof(f) && !ferror(f) && seen == (1U << LEN(rule)) - 1 && !fclose(f), "status inventory");
    free(line);
}

/* The reported outer IDs still need comparison to the approved mapping. */
static void id_map(const char *path) {
    FILE *f = fopen(path, "re");
    DIES_UNLESS(f, path);
    unsigned long inner, outer, count;
    char extra;
    DIES_UNLESS(fscanf(f, "%lu %lu %lu %c", &inner, &outer, &count, &extra) == 3 &&
                feof(f) && !ferror(f) && !fclose(f) && inner == ID && outer > 0 &&
                outer < UINT32_MAX && count == 1, path);
    printf("mapping %s %lu %lu 1\n", path, inner, outer);
}

static void namespace_refs(void) {
    static const char *const names[] = {"user", "mnt", "pid", "net", "ipc", "uts"};
    for (size_t i = 0; i < LEN(names); ++i) {
        char p[32];
        struct stat s;
        snprintf(p, sizeof p, "/proc/self/ns/%s", names[i]);
        DIES_UNLESS(!stat(p, &s), p);
        printf("ns.%s dev=%ju ino=%ju\n", names[i], (uintmax_t)s.st_dev, (uintmax_t)s.st_ino);
    }
}

static void tree(void) {
    static const char *const root[] = {"case", "lib64", "proc", "run"};
    static const char *const casefiles[] = {"server.test"};
    static const char *const libs[] = {"ld-linux-x86-64.so.2", "libc.so.6", "libm.so.6"};
    static const char *const files[] = {"/case/server.test", "/lib64/ld-linux-x86-64.so.2",
                                       "/lib64/libc.so.6", "/lib64/libm.so.6"};
    struct stat s;
    struct statfs fs;
    char cwd[32];
    DIES_UNLESS(getcwd(cwd, sizeof cwd) && !strcmp(cwd, "/run/cwd"), "cwd");
    names("/", root, LEN(root), 0);
    DIES_UNLESS(!lstat("/case", &s) && S_ISDIR(s.st_mode), "/case");
    DIES_UNLESS(!lstat("/lib64", &s) && S_ISDIR(s.st_mode), "/lib64");
    names("/case", casefiles, LEN(casefiles), 0);
    names("/lib64", libs, LEN(libs), 0);
    for (size_t i = 0; i < LEN(files); ++i) {
        DIES_UNLESS(!lstat(files[i], &s) && S_ISREG(s.st_mode) && s.st_nlink == 1 &&
                    (s.st_mode & 07777) == (i < 2 ? 0555 : 0444) && s.st_size > 0 &&
                    (i || s.st_size == 208459440), files[i]);
        printf("file %s dev=%ju ino=%ju bytes=%jd\n", files[i], (uintmax_t)s.st_dev,
               (uintmax_t)s.st_ino, (intmax_t)s.st_size);
    }
    DIES_UNLESS(!statfs("/run", &fs) && fs.f_type == TMPFS_MAGIC &&
                fs.f_frsize > 0 && fs.f_blocks > 0 &&
                fs.f_blocks <= (32UL * 1024 * 1024) / (unsigned long)fs.f_frsize &&
                fs.f_files > 0 && fs.f_files <= 4096, "tmpfs finite bounds");
    printf("tmpfs max_bytes=%ju max_inodes=%ju\n",
           (uintmax_t)fs.f_blocks * (uintmax_t)fs.f_frsize, (uintmax_t)fs.f_files);
    DIES_UNLESS(!lstat("/run", &s) && S_ISDIR(s.st_mode) && (s.st_mode & 07777) == 0700 &&
                s.st_uid == ID && s.st_gid == ID, "/run ownership/mode");
    names("/run", scratch, LEN(scratch), 0);
    for (size_t i = 0; i < LEN(scratch); ++i) {
        char path[32];
        snprintf(path, sizeof path, "/run/%s", scratch[i]);
        DIES_UNLESS(!lstat(path, &s) && S_ISDIR(s.st_mode) && (s.st_mode & 07777) == 0700 &&
                    s.st_uid == ID && s.st_gid == ID, path);
        names(path, NULL, 0, 0);
    }
}

int main(int argc, char **argv, char **envp) {
    (void)argv;
    DIES_UNLESS(argc == 1, "inspect-only; no arguments accepted");
    DIES_UNLESS(getuid() == ID && geteuid() == ID && getgid() == ID && getegid() == ID,
                "wrong synthetic inside identity");
    exact_env(envp);
    struct statfs fs;
    DIES_UNLESS(!statfs("/proc", &fs) && fs.f_type == PROC_SUPER_MAGIC, "real procfs");
    status();
    id_map("/proc/self/uid_map");
    id_map("/proc/self/gid_map");
    FILE *sg = fopen("/proc/self/setgroups", "re");
    char setting[8];
    DIES_UNLESS(sg && fgets(setting, sizeof setting, sg) && !strcmp(setting, "deny\n") &&
                fgetc(sg) == EOF && feof(sg) && !ferror(sg) && !fclose(sg), "setgroups policy");
    mounts();
    stdio_pipes();
    tree();
    namespace_refs();
    stdio_pipes();
    puts("LOCAL_CHECKS_OK; INSPECT_ONLY; EXTERNAL_ATTESTATION_REQUIRED; NOT_RUN");
    return fflush(stdout) == 0 && !ferror(stdout) ? 0 : 1;
}

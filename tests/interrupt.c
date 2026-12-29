// Test processes only. Stop around the first successful file or directory
// flush. No fault-injection path is present in either production executable.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

static int flush(int fd, const char *name) {
    int (*real_sync)(int) = dlsym(RTLD_NEXT, name);
    const char *point = getenv("CENTER_TEST_STOP");
    struct stat info;
    if (!real_sync || fstat(fd, &info)) _exit(92);
    int dir = S_ISDIR(info.st_mode);
    static unsigned files, dirs;
    unsigned occurrence = dir ? ++dirs : ++files;
    const char *nth = getenv("CENTER_TEST_NTH");
    if (nth && occurrence != strtoul(nth, NULL, 10)) point = NULL;
    if (point && !strcmp(point, dir ? "before-dir" : "before-file")) _exit(91);
    int result = real_sync(fd);
    if (!result && point && !strcmp(point, dir ? "after-dir" : "after-file")) _exit(91);
    return result;
}
int fsync(int fd) { return flush(fd, "fsync"); }
int fdatasync(int fd) { return flush(fd, "fdatasync"); }

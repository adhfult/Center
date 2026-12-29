// Linux helper. Exec from a small native parent so Python's high-water RSS
// does not carry into the child. The measurement excludes this parent's start.
#define _GNU_SOURCE
#include <fcntl.h>
#include <stdio.h>
#include <sys/resource.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

static long long nanos(void) {
    struct timespec ts;
    if (clock_gettime(CLOCK_MONOTONIC, &ts)) _exit(120);
    return ts.tv_sec * 1000000000LL + ts.tv_nsec;
}

int main(int argc, char **argv) {
    if (argc < 2) return 121;
    int sink = open("/dev/null", O_WRONLY | O_CLOEXEC);
    if (sink < 0) return 122;
    long long start = nanos();
    pid_t pid = fork();
    if (pid < 0) return 123;
    if (pid == 0) {
        if (dup2(sink, STDOUT_FILENO) < 0) _exit(124);
        alarm(5);
        execv(argv[1], argv + 1);
        _exit(125);
    }
    int status;
    struct rusage usage;
    if (wait4(pid, &status, 0, &usage) != pid || !WIFEXITED(status)) return 126;
    printf("%lld %ld %d\n", nanos() - start, usage.ru_maxrss, WEXITSTATUS(status));
    return 0;
}

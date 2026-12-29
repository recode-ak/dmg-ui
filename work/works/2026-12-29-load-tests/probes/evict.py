# python3 work/works/2026-12-29-load-tests/probes/evict.py packages checks docs
# Вытесняет файлы каталогов из кеша страниц: следующий прогон читает их с диска.
import os,sys
n=b=0
for root in sys.argv[1:]:
    for d,ds,fs in os.walk(root):
        for f in fs:
            p=os.path.join(d,f)
            try: fd=os.open(p,os.O_RDONLY)
            except OSError: continue
            os.posix_fadvise(fd,0,0,os.POSIX_FADV_DONTNEED); b+=os.fstat(fd).st_size; os.close(fd); n+=1
print(n,'файлов',b>>20,'МБ')

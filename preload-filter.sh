# Disposable fixture only. Preserve every supported non-egress preload.
# Input is a postgres -C catalog configuration string, not a shell program.
fixture_preload_filter(){
  LC_ALL=C awk '
  BEGIN{FS=","; ORS=""; n=0}
  NR!=1 {bad=1}
  {
    for(i=1;i<=NF;i++){
      x=$i; gsub(/^[[:space:]]+|[[:space:]]+$/,"",x)
      if(x=="" && NF==1) continue
      if(x !~ /^(\$libdir\/)?[A-Za-z_][A-Za-z0-9_]*$/){bad=1;continue}
      normalized=x; sub(/^\$libdir\//,"",normalized)
      if(normalized=="pg_net" || normalized=="pg_cron") continue
      if(normalized=="http" || normalized=="postgres_fdw" || normalized=="dblink"){bad=1;continue}
      items[++n]=x
    }
  }
  END{if(bad)exit 1; for(i=1;i<=n;i++){if(i>1)printf ",";printf "%s",items[i]} printf "\n"}'
}

"""A conservative Retry-After parser for private pull output; expose delay only."""
from pathlib import Path
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import math,re,sys
def delay(text, now=None):
    now=now or datetime.now(timezone.utc)
    values=[]
    for value in re.findall(r"(?im)\bretry-after\s*:\s*([^\r\n]+)", text):
        value=value.strip()
        if re.fullmatch(r"\d+",value):
            values.append(min(int(value),86400))
        else:
            try:
                date=parsedate_to_datetime(value)
                if date.tzinfo is None: date=date.replace(tzinfo=timezone.utc)
                values.append(min(max(0,math.ceil((date-now).total_seconds())),86400))
            except (ValueError,TypeError,OverflowError):
                # A malformed header is not a mandate for an immediate retry.
                values.append(86400)
    return max(values,default=0)
if __name__=='__main__':
    if len(sys.argv)!=2:raise SystemExit(2)
    print(delay(Path(sys.argv[1]).read_text(errors='replace')))

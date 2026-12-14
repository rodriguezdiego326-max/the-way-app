const fail=message=>{throw Error(message||'screen_check_failed');};
const stable=value=>JSON.stringify(value);
const assert={ok:(value,message)=>{if(!value)fail(message);},equal:(a,b,message)=>{if(a!==b)fail(message||'Values differ: '+stable([a,b]));},notEqual:(a,b)=>{if(a===b)fail('Unexpected equality');},deepEqual:(a,b)=>{if(stable(a)!==stable(b))fail('Structured values differ');},match:(value,pattern)=>{if(!pattern.test(value))fail('Text mismatch');},fail};
export default assert;

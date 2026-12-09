// Same CPF and telephone rules used by Shopping's checkoutValidation.
export function isValidCPF(value:string):boolean{
 const digits=value.replace(/\D/g,'');
 if(!/^\d{11}$/.test(digits)||/^(\d)\1{10}$/.test(digits))return false;
 const nums=[...digits].map(Number);
 const digit=(size:number)=>((nums.slice(0,size).reduce((sum,n,i)=>sum+n*(size+1-i),0)*10)%11)%10;
 return digit(9)===nums[9]&&digit(10)===nums[10];
}
export function isValidPhone(value:string):boolean{return /^\d{10,11}$/.test(value.replace(/\D/g,''));}

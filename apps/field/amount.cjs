'use strict'
module.exports=function amount(c){
 const p=c.price===undefined?'1000000':c.price
 if(typeof p!=='string'||!/^[1-9][0-9]{0,38}$/.test(p)||BigInt(p)>=2n**128n)throw Error('Invalid umec amount')
 if(c.link&&c.link.price!==p)throw Error('Grant price mismatch')
 return p
}

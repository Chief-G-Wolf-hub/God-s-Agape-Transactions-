// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
// Isolated testnet prototype; not audited or production ready.
contract WTP {
 string public name; string public symbol; uint8 public constant decimals=18;
 uint256 public immutable cap; uint256 public totalSupply; address public immutable admin;
 bool public immutable restricted; bool public paused;
 mapping(address=>uint256) public balanceOf;
 mapping(address=>mapping(address=>uint256)) public allowance;
 mapping(address=>bool) public eligible;
 event Transfer(address indexed from,address indexed to,uint256 value);
 event Approval(address indexed owner,address indexed spender,uint256 value);
 event Eligibility(address indexed account,bool allowed);
 event Pause(bool paused);
 modifier onlyAdmin(){require(msg.sender==admin,"admin");_;}
 constructor(bool security){require(block.chainid==1740,"testnet only");admin=msg.sender;restricted=security;name=security?"We the People Security TEST":"We the People Utility TEST";symbol=security?"WTPSEC":"WTPUTIL";cap=uint256(security?500000:50000000)*10**decimals;}
 function setEligible(address a,bool b) external onlyAdmin {eligible[a]=b;emit Eligibility(a,b);}
 function setPaused(bool b) external onlyAdmin {paused=b;emit Pause(b);}
 function check(address a) internal view {require(a!=address(0),"zero");require(!restricted||eligible[a],"eligibility");}
 function mint(address to,uint256 n) external onlyAdmin {require(!paused&&n>0&&n<=cap-totalSupply,"mint");check(to);totalSupply+=n;balanceOf[to]+=n;emit Transfer(address(0),to,n);}
 function move(address from,address to,uint256 n) internal {require(!paused,"paused");check(from);check(to);require(balanceOf[from]>=n,"balance");balanceOf[from]-=n;balanceOf[to]+=n;emit Transfer(from,to,n);}
 function transfer(address to,uint256 n) external returns(bool){move(msg.sender,to,n);return true;}
 function approve(address spender,uint256 n) external returns(bool){require(!paused,"paused");check(msg.sender);check(spender);allowance[msg.sender][spender]=n;emit Approval(msg.sender,spender,n);return true;}
 function transferFrom(address from,address to,uint256 n) external returns(bool){check(msg.sender);require(allowance[from][msg.sender]>=n,"allowance");allowance[from][msg.sender]-=n;move(from,to,n);return true;}
}

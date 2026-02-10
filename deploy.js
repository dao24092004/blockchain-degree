require('dotenv').config();
const { ethers } = require('ethers');
const solc = require('solc');

// 1. MÃ NGUỒN SMART CONTRACT
const contractSource = `
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

contract DocumentStore {
    string public name;
    address public owner;
    mapping(bytes32 => bool) public documents;

    event DocumentIssued(bytes32 indexed document);

    constructor(string memory _name, address _owner) {
        name = _name;
        owner = _owner;
    }

    function issue(bytes32 document) public {
        require(msg.sender == owner, "Only owner can issue");
        require(!documents[document], "Document already issued");
        documents[document] = true;
        emit DocumentIssued(document);
    }

    function isIssued(bytes32 document) public view returns (bool) {
        return documents[document];
    }
}
`;

async function main() {
    console.log("🚀 Đang chuẩn bị Deploy từ Node.js...");

    // 2. Kết nối mạng
    const provider = new ethers.providers.JsonRpcProvider("http://127.0.0.1:8545");

    // Private Key Admin (Lấy từ danh sách ví Ganache của bạn)
    const privateKey = "0xe50e87f70fd3c93985c3f6b0a52224b0a25614ee1b9b3ef9c60f2b550b0c3503";
    const wallet = new ethers.Wallet(privateKey, provider);

    console.log(`📡 Network: Localhost 8545`);
    console.log(`👛 Deployer: ${wallet.address}`);

    // 3. Biên dịch (Compile) - FIX LỖI INVALID OPCODE TẠI ĐÂY
    console.log("🔨 Đang biên dịch Contract (Target: London EVM)...");
    const input = {
        language: 'Solidity',
        sources: { 'DocumentStore.sol': { content: contractSource } },
        settings: {
            // --- CẤU HÌNH QUAN TRỌNG ĐỂ FIX LỖI ---
            optimizer: { enabled: true, runs: 200 },
            evmVersion: 'london', // Ép dùng phiên bản cũ để tương thích Ganache
            // ---------------------------------------
            outputSelection: { '*': { '*': ['*'] } }
        }
    };

    const output = JSON.parse(solc.compile(JSON.stringify(input)));

    // Check lỗi biên dịch
    if (output.errors) {
        const errors = output.errors.filter(e => e.severity === 'error');
        if (errors.length > 0) {
            console.error("❌ Lỗi biên dịch:", errors);
            process.exit(1);
        }
    }

    const bytecode = output.contracts['DocumentStore.sol']['DocumentStore'].evm.bytecode.object;
    const abi = output.contracts['DocumentStore.sol']['DocumentStore'].abi;

    // 4. Deploy
    console.log("⏳ Đang gửi giao dịch Deploy...");
    const factory = new ethers.ContractFactory(abi, bytecode, wallet);

    // Deploy với tham số
    const contract = await factory.deploy(
        "Dai Hoc Cong Nghe - OpenCerts",
        "0x059dD400F6CAc6cB371906e173A1582fa27703eD",
        { gasLimit: 3000000 } // Set gas cao để đảm bảo thành công
    );

    await contract.deployed();

    console.log("\n==================================================");
    console.log("✅ DEPLOY THÀNH CÔNG!");
    console.log("📜 CONTRACT ADDRESS:", contract.address);
    console.log("==================================================\n");
    console.log("👉 Copy địa chỉ trên vào file .env dòng CONTRACT_ADDRESS");
}

main().catch((error) => {
    console.error("❌ Lỗi:", error);
    process.exit(1);
});
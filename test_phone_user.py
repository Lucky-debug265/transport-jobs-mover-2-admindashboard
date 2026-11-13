#!/usr/bin/env python3
"""
Test to create a user with phone number and verify admin users endpoint
"""

import requests
import json

# Configuration
BASE_URL = "https://transport-jobs-2--51k6g4le.preview.emergentagent.com/api"
ADMIN_CREDENTIALS = {
    "email": "moverinfo1@gmail.com",
    "password": "QA96LYnQizfV@NY"
}

def test_user_with_phone():
    session = requests.Session()
    session.headers.update({
        'Content-Type': 'application/json',
        'Accept': 'application/json'
    })
    
    # Create a test user with phone number
    test_user = {
        "full_name": "Test",
        "surname": "User",
        "email": "testuser@example.com",
        "physical_address": "123 Test Street",
        "country": "South Africa",
        "province": "Gauteng",
        "password": "Test1234!",
        "user_type": "user",
        "terms_accepted": True,
        "phone": "+27123456789"
    }
    
    print("Creating test user with phone number...")
    response = session.post(f"{BASE_URL}/auth/register", json=test_user)
    if response.status_code == 200:
        print("✅ Test user created successfully")
    elif response.status_code == 400 and "already registered" in response.text:
        print("⚠️ Test user already exists")
    else:
        print(f"❌ Failed to create test user: {response.text}")
        return
    
    # Login as admin
    response = session.post(f"{BASE_URL}/auth/admin/login", json=ADMIN_CREDENTIALS)
    if response.status_code != 200:
        print(f"❌ Admin login failed: {response.text}")
        return
    
    token = response.json()['token']
    session.headers.update({'Authorization': f'Bearer {token}'})
    
    # Get users and check phone fields
    response = session.get(f"{BASE_URL}/admin/users")
    if response.status_code != 200:
        print(f"❌ Admin users failed: {response.text}")
        return
    
    users = response.json()
    print(f"\nFound {len(users)} users:")
    
    for i, user in enumerate(users):
        phone = user.get('phone', 'N/A')
        print(f"  User {i+1}: {user.get('full_name')} {user.get('surname')} - Phone: {phone}")

if __name__ == "__main__":
    test_user_with_phone()